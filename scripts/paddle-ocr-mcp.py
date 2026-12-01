#!/usr/bin/env python3
"""PaddleOCR MCP server (Streamable HTTP, JSON-RPC).

Endpoints:
  GET  /health   -> {"ok": true, "lang": "..."}
  POST /mcp      -> initialize / notifications/initialized / tools/list / tools/call

Tool: paddle_ocr
  arguments: { image_base64: str, mime_type?: str, language?: str }
  result:    { content: [{type: "text", text: "..."}], structuredContent: {text} }
"""

import base64
import io
import json
import os
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ.setdefault("FLAGS_use_mkldnn", "0")

import numpy as np
from PIL import Image
from paddleocr import PaddleOCR

LANG = os.environ.get("PADDLE_OCR_LANG", "chinese_cht")
HOST = os.environ.get("OCR_MCP_HOST", "127.0.0.1")
PORT = int(os.environ.get("OCR_MCP_PORT", "8787"))
PROTOCOL = os.environ.get("OCR_MCP_PROTOCOL", "2024-11-05")
TOKEN = os.environ.get("OCR_MCP_TOKEN", "")

_engine = None
_engine_lock = threading.Lock()
_infer_lock = threading.Lock()


def get_engine() -> PaddleOCR:
    global _engine
    with _engine_lock:
        if _engine is None:
            print(f"[ocr] loading PaddleOCR lang={LANG} ...", file=sys.stderr, flush=True)
            _engine = PaddleOCR(
                lang=LANG,
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=False,
                enable_mkldnn=False,
            )
            print("[ocr] model ready", file=sys.stderr, flush=True)
    return _engine


def decode_image(args: dict) -> bytes:
    for key in ("image_base64", "image", "img", "image_data"):
        value = args.get(key)
        if isinstance(value, str) and value:
            if value.startswith("data:") and "," in value:
                value = value.split(",", 1)[1]
            return base64.b64decode(value)
    return b""


def ocr_bytes(data: bytes) -> str:
    image = Image.open(io.BytesIO(data)).convert("RGB")
    array = np.array(image)[:, :, ::-1]  # RGB -> BGR for PaddleOCR
    with _infer_lock:
        results = get_engine().predict(array)

    lines = []
    for item in results:
        texts = None
        try:
            texts = item["rec_texts"]
        except Exception:
            if isinstance(item, dict):
                texts = item.get("rec_texts")
        for text in texts or []:
            text = str(text).strip()
            if text:
                lines.append(text)
    return "\n".join(lines)


def rpc_result(request_id, result):
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


def rpc_error(request_id, code, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


TOOL = {
    "name": "paddle_ocr",
    "description": "PaddleOCR image text recognition (Traditional Chinese first).",
    "inputSchema": {
        "type": "object",
        "properties": {
            "image_base64": {"type": "string", "description": "Base64 image bytes (no data URL prefix required)"},
            "mime_type": {"type": "string"},
            "language": {"type": "string"},
        },
        "required": ["image_base64"],
    },
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f"[ocr] {self.address_string()} {fmt % args}", file=sys.stderr, flush=True)

    def send_json(self, status: int, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def authorized(self) -> bool:
        if not TOKEN:
            return True
        return self.headers.get("authorization", "") == f"Bearer {TOKEN}"

    def do_GET(self):
        if self.path.split("?")[0] in ("/health", "/"):
            self.send_json(200, {"ok": True, "lang": LANG, "tool": TOOL["name"]})
        else:
            self.send_json(404, {"error": "not found"})

    def do_POST(self):
        path = self.path.split("?")[0]
        if path not in ("/mcp", "/mcp/", "/"):
            self.send_json(404, {"error": "not found"})
            return

        if not self.authorized():
            self.send_json(401, {"error": "unauthorized"})
            return

        length = int(self.headers.get("content-length") or 0)
        if length > 64 * 1024 * 1024:
            self.send_json(413, {"error": "payload too large"})
            return
        raw = self.rfile.read(length) if length else b""
        try:
            payload = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            self.send_json(400, {"error": "invalid json"})
            return

        method = payload.get("method")
        request_id = payload.get("id")

        if method == "initialize":
            self.send_json(
                200,
                rpc_result(request_id, {
                    "protocolVersion": PROTOCOL,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "paddle-ocr-mcp", "version": "1.0.0"},
                }),
                {"mcp-session-id": uuid.uuid4().hex},
            )
            return

        if method in ("notifications/initialized", "notifications/cancelled"):
            self.send_response(202)
            self.send_header("content-length", "0")
            self.end_headers()
            return

        if method == "ping":
            self.send_json(200, rpc_result(request_id, {}))
            return

        if method == "tools/list":
            self.send_json(200, rpc_result(request_id, {"tools": [TOOL]}))
            return

        if method == "tools/call":
            params = payload.get("params") or {}
            name = params.get("name")
            if name not in ("paddle_ocr", "ocr", "ocr_image"):
                self.send_json(200, rpc_error(request_id, -32602, f"unknown tool: {name}"))
                return
            args = params.get("arguments") or {}
            data = decode_image(args)
            if not data:
                self.send_json(200, rpc_error(request_id, -32602, "image_base64 is required"))
                return
            try:
                text = ocr_bytes(data)
            except Exception as exc:  # keep protocol alive, report tool error
                self.send_json(200, rpc_result(request_id, {
                    "content": [{"type": "text", "text": f"OCR failed: {exc}"}],
                    "isError": True,
                }))
                return
            self.send_json(200, rpc_result(request_id, {
                "content": [{"type": "text", "text": text}],
                "structuredContent": {"text": text},
                "isError": False,
            }))
            return

        self.send_json(200, rpc_error(request_id, -32601, f"unknown method: {method}"))


def main():
    get_engine()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[ocr] PaddleOCR MCP listening on http://{HOST}:{PORT}/mcp (lang={LANG})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
