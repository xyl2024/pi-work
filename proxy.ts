import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE_NAME, isAuthDisabled, verifySessionToken } from "@/lib/server/auth";
import { isDesktopMode } from "@/lib/server/trust-boundary";
import { resolveBearerCwd, resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";

const OPEN_API_PREFIX = "/api/open/";
const OPEN_API_DOC_PATH = "/api/open/openapi.json";

const H5_PAGE_PREFIX = "/h5/";
const H5_API_PREFIX = "/api/h5/";
const H5_UNAVAILABLE_PATH = "/h5/unavailable";
const H5_FRAME_ANCESTORS = "frame-ancestors *";

const LOGIN_PATH = "/login";

function isPublicPath(pathname: string): boolean {
  if (pathname === LOGIN_PATH) return true;
  if (pathname.startsWith("/api/auth/session/")) return true;
  return false;
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function tokenAccepted(req: NextRequest): boolean {
  return verifySessionToken(req.cookies.get(AUTH_COOKIE_NAME)?.value);
}

function withFrameAncestors(res: NextResponse): NextResponse {
  res.headers.set("Content-Security-Policy", H5_FRAME_ANCESTORS);
  return res;
}

function h5PageSlug(pathname: string): string | null {
  if (!pathname.startsWith(H5_PAGE_PREFIX)) return null;
  const slug = pathname.slice(H5_PAGE_PREFIX.length);
  return slug && !slug.includes("/") ? slug : null;
}

function h5ApiSlug(pathname: string): string | null {
  if (!pathname.startsWith(H5_API_PREFIX)) return null;
  const slug = pathname.slice(H5_API_PREFIX.length).split("/")[0];
  return slug || null;
}

function h5PageResponse(pathname: string, req: NextRequest): NextResponse {
  if (pathname === H5_UNAVAILABLE_PATH) return withFrameAncestors(NextResponse.next());
  const slug = h5PageSlug(pathname);
  if (slug && resolveH5ChannelBySlug(slug)) return withFrameAncestors(NextResponse.next());
  return withFrameAncestors(NextResponse.rewrite(new URL(H5_UNAVAILABLE_PATH, req.url)));
}

function h5ApiResponse(pathname: string): NextResponse | null {
  const slug = h5ApiSlug(pathname);
  if (!slug) return null;
  if (resolveH5ChannelBySlug(slug)) return NextResponse.next();
  return NextResponse.json({ error: "not_found" }, { status: 404 });
}

function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(AUTH_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return res;
}

export default function authProxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith(OPEN_API_PREFIX)) {
    if (pathname === OPEN_API_DOC_PATH) return NextResponse.next();
    if (resolveBearerCwd(req)) return NextResponse.next();
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (pathname === H5_UNAVAILABLE_PATH || pathname.startsWith(H5_PAGE_PREFIX)) {
    return h5PageResponse(pathname, req);
  }

  if (pathname.startsWith(H5_API_PREFIX)) {
    return h5ApiResponse(pathname) ?? NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const desktop = isDesktopMode();

  if (isAuthDisabled()) {
    if (pathname === LOGIN_PATH) return NextResponse.redirect(new URL("/", req.url));
    return NextResponse.next();
  }

  if (desktop && pathname === LOGIN_PATH) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  if (!req.cookies.get(AUTH_COOKIE_NAME)) {
    if (isPublicPath(pathname)) return NextResponse.next();
    if (isApiPath(pathname)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    if (desktop) return NextResponse.next();
    return NextResponse.redirect(new URL(LOGIN_PATH, req.url));
  }

  if (tokenAccepted(req)) {
    if (pathname === LOGIN_PATH) return NextResponse.redirect(new URL("/", req.url));
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return clearSessionCookie(NextResponse.next());
  }
  if (isApiPath(pathname)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (desktop) return NextResponse.next();
  return NextResponse.redirect(new URL(LOGIN_PATH, req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
