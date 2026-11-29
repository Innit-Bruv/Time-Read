import { createHmac, timingSafeEqual } from "node:crypto";

export const ownerCookie = "timeread-owner";
export const ownerSessionSeconds = 180 * 24 * 60 * 60;
export const deviceLinkMinutes = 15;

function signature(purpose: "link" | "device", expiry: string) {
    const secret = process.env.INTERNAL_API_SECRET?.trim();
    return secret ? createHmac("sha256", secret).update(`timeread:${purpose}:${expiry}`).digest("base64url") : undefined;
}

function validToken(purpose: "link" | "device", token?: string) {
    if (!token) return false;
    const [expiry, proof, extra] = token.split(".");
    if (!/^\d{10}$/.test(expiry) || !proof || extra !== undefined || Number(expiry) <= Date.now() / 1000) return false;
    const expected = signature(purpose, expiry);
    if (!expected || proof.length !== expected.length) return false;
    const supplied = Buffer.from(proof);
    const original = Buffer.from(expected);
    return supplied.length === original.length && timingSafeEqual(supplied, original);
}

export function hasOwnerAccess(headers: Pick<Headers, "get">) {
    const cookie = headers.get("cookie")?.split(";").map((entry) => entry.trim())
        .find((entry) => entry.startsWith(`${ownerCookie}=`));
    return validToken("device", cookie?.slice(ownerCookie.length + 1));
}

export function exchangePrivateLink(token: string) {
    if (!validToken("link", token)) return;
    const expiry = String(Math.floor(Date.now() / 1000) + ownerSessionSeconds);
    return `${expiry}.${signature("device", expiry)}`;
}

export function createDeviceLinkToken() {
    const expiresAt = Math.floor(Date.now() / 1000) + deviceLinkMinutes * 60;
    const proof = signature("link", String(expiresAt));
    if (proof) return { token: `${expiresAt}.${proof}`, expires_at: expiresAt };
}
