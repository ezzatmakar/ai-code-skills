import { NextRequest, NextResponse } from "next/server";

// Sends anonymous shoppers to the login page before they reach checkout.
export function middleware(req: NextRequest) {
  const session = req.cookies.get("session");
  if (!session) {
    return NextResponse.redirect(new URL("/?login=1", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/checkout/:path*", "/api/cart/:path*"],
};
