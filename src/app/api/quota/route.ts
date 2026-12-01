import { apiUser, fail, json } from '@/lib/http'
import { quotaSummary } from '@/lib/quota'

export async function GET() {
  try {
    const user = await apiUser()
    return json(await quotaSummary(user.id))
  } catch (error) {
    return fail(error)
  }
}
