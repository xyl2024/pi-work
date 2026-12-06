import { NextResponse } from "next/server";
import {
  getAuthUsername,
  isAuthDisabled,
  isLoginEnabled,
  isRequestAuthenticated,
  isUsingDefaultCredentials,
} from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authDisabled = isAuthDisabled();
  const loginEnabled = isLoginEnabled();
  if (!isRequestAuthenticated(req)) {
    return NextResponse.json({ authenticated: false, authDisabled, loginEnabled });
  }
  return NextResponse.json({
    authenticated: true,
    authDisabled,
    loginEnabled,
    username: authDisabled ? null : getAuthUsername(),
    usingDefaultCredentials: isUsingDefaultCredentials(),
  });
}
