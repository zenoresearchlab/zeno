import { authErrorResponse, authJson, getWalletSession } from "@/lib/auth/server";

export async function GET() {
  try {
    const session = await getWalletSession();
    return authJson({ session }, session ? 200 : 401);
  } catch (error) { return authErrorResponse(error); }
}
