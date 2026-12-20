import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { env } from "@/lib/env";
import { isLoopbackAddress, isPublicAddress } from "./ip-rules";

/**
 * Outbound HTTP for URLs other people give us (webhook endpoints, deck URLs). Only https, no
 * credentials in the URL, and every address the host resolves to must be public: the check
 * runs inside the connection's DNS lookup, so the address that was checked is the one
 * connected to (no DNS rebinding). Redirects are re-checked hop by hop. In development only,
 * http and https to localhost are allowed so a local listener can receive test deliveries.
 */

export type OutboundFailure = "blocked" | "timeout" | "too_large" | "network";

/** A refused or failed outbound request. The message is plain words, safe to show the owner of the URL. */
export class OutboundError extends Error {
  readonly reason: OutboundFailure;
  constructor(reason: OutboundFailure, message: string) {
    super(message);
    this.name = "OutboundError";
    this.reason = reason;
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function allowLocal(): boolean {
  return env.NODE_ENV === "development";
}

/** True for addresses outbound requests may connect to. */
export function outboundAddressAllowed(address: string): boolean {
  return isPublicAddress(address) || (allowLocal() && isLoopbackAddress(address));
}

/**
 * Checks a URL before any connection: scheme, credentials and literal IP hosts. Host names are
 * checked again at connect time, after DNS. Throws OutboundError("blocked").
 */
export function checkOutboundUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // An unparseable URL is reported as a blocked target below.
    throw new OutboundError("blocked", "That isn’t a valid URL.");
  }
  const local = allowLocal() && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new OutboundError("blocked", "Use an https:// URL.");
  }
  if (url.username || url.password) throw new OutboundError("blocked", "Remove the user name and password from the URL.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !outboundAddressAllowed(host)) {
    throw new OutboundError("blocked", "That address is private or reserved. Use a public https URL.");
  }
  return url;
}

/** DNS lookup that refuses to connect when any resolved address is private, loopback or reserved. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true, family: options.family }, (error, addresses: LookupAddress[]) => {
    if (error) {
      callback(error, "", 0);
      return;
    }
    if (addresses.length === 0 || !addresses.every((a) => outboundAddressAllowed(a.address))) {
      callback(new OutboundError("blocked", `${hostname} resolves to a private or reserved address.`), "", 0);
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export type SafeRequestOptions = {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxResponseBytes: number;
  /** "error" fails when the response is larger; "truncate" keeps the first bytes and stops reading. */
  overflow: "error" | "truncate";
  maxRedirects: number;
};

export type SafeResponse = { status: number; headers: IncomingHttpHeaders; body: Buffer; truncated: boolean; url: string };

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function once(url: URL, opts: SafeRequestOptions, deadline: number): Promise<SafeResponse> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(new OutboundError("timeout", `No answer within ${Math.round(opts.timeoutMs / 1000)} seconds.`));
      return;
    }
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(url, {
      method: opts.method,
      headers: { "User-Agent": "RoundPath/1.0", ...opts.headers },
      lookup: guardedLookup,
    });
    const timer = setTimeout(() => {
      req.destroy(new OutboundError("timeout", `No answer within ${Math.round(opts.timeoutMs / 1000)} seconds.`));
    }, remaining);

    const fail = (error: unknown) => {
      clearTimeout(timer);
      if (error instanceof OutboundError) reject(error);
      else reject(new OutboundError("network", error instanceof Error ? `Connection failed: ${error.message}` : "Connection failed."));
    };

    req.on("error", fail);
    req.on("response", (res: IncomingMessage) => {
      const declared = Number(res.headers["content-length"] ?? 0);
      if (opts.overflow === "error" && declared > opts.maxResponseBytes) {
        res.destroy();
        fail(new OutboundError("too_large", "The response is larger than allowed."));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      let truncated = false;
      res.on("data", (chunk: Buffer) => {
        if (truncated) return;
        size += chunk.length;
        if (size > opts.maxResponseBytes) {
          if (opts.overflow === "error") {
            res.destroy();
            fail(new OutboundError("too_large", "The response is larger than allowed."));
            return;
          }
          chunks.push(chunk.subarray(0, chunk.length - (size - opts.maxResponseBytes)));
          truncated = true;
          clearTimeout(timer);
          res.destroy();
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks), truncated, url: url.toString() });
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        clearTimeout(timer);
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks), truncated, url: url.toString() });
      });
      res.on("error", fail);
    });
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

/** One guarded request, following up to `maxRedirects` redirects (each hop re-checked). */
export async function safeRequest(rawUrl: string, opts: SafeRequestOptions): Promise<SafeResponse> {
  const deadline = Date.now() + opts.timeoutMs;
  let url = checkOutboundUrl(rawUrl);
  let request = opts;
  for (let hop = 0; ; hop++) {
    const response = await once(url, request, deadline);
    const location = response.headers.location;
    if (!REDIRECTS.has(response.status) || !location || hop >= opts.maxRedirects) return response;
    url = checkOutboundUrl(new URL(location, url).toString());
    // Like browsers: a 303, or a 301/302 after POST, continues as GET without a body.
    if (response.status === 303 || (request.method === "POST" && response.status < 303)) {
      request = { ...request, method: "GET", body: undefined };
    }
  }
}
