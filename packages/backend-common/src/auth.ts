import { SignJWT, jwtVerify } from "jose";
import { JWT_SECRET } from "@repo/backend-common/config";

const ALGORITHM = "HS256";
const key = new TextEncoder().encode(JWT_SECRET);

/** Create a signed token that identifies the user. */
export async function signToken(userId: string): Promise<string> {
    return new SignJWT({ userId })
        .setProtectedHeader({ alg: ALGORITHM })
        .setIssuedAt()
        .sign(key);
}

/**
 * Return the user ID in a valid token, or null for a missing, malformed,
 * tampered or wrongly signed token. Never throws.
 */
export async function verifyToken(token: string | null | undefined): Promise<string | null> {
    if (!token) return null;
    try {
        const { payload } = await jwtVerify(token, key, { algorithms: [ALGORITHM] });
        return typeof payload.userId === "string" && payload.userId ? payload.userId : null;
    } catch {
        return null;
    }
}
