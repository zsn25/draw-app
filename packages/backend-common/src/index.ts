const INSECURE_SECRETS = new Set([
    "123123",
    "secret",
    "changeme",
    "replace-with-a-random-secret-of-at-least-16-characters", // the .env.example placeholder
]);

function readJwtSecret(): string {
    const secret = process.env.JWT_SECRET?.trim();
    if (!secret) {
        throw new Error(
            "JWT_SECRET is not set. Add it to the app's .env file (see .env.example) " +
            "and use the same value for the HTTP API and the WebSocket server."
        );
    }
    if (secret.length < 16 || INSECURE_SECRETS.has(secret)) {
        throw new Error("JWT_SECRET is too weak. Use a random value of at least 16 characters.");
    }
    return secret;
}

export const JWT_SECRET = readJwtSecret();
