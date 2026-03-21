import { NextRequest, NextResponse } from "next/server";

// Self-signed cert on the backend — disable verification for this server-to-server call
process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = "0";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ?? "https://34.60.183.121";

async function proxy(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const pathStr = path.join("/");
  const search = request.nextUrl.search;
  const url = `${BACKEND_URL}/${pathStr}${search}`;

  const headers = new Headers(request.headers);
  headers.delete("host");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = await fetch(url, {
    method: request.method,
    headers,
    body: body !== undefined ? Buffer.from(body) : undefined,
  });

  const responseHeaders = new Headers(upstream.headers);
  // Strip encoding so Next.js doesn't double-decompress
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("transfer-encoding");

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
