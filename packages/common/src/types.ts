import { z } from "zod";

// 254 is the longest valid email address. bcrypt only uses the first 72 bytes of a password.
const email = z.string().trim().email("Enter a valid email address").max(254, "Email is too long");

export const CreateUserSchema = z.object({
    email,
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(50, "Name must be at most 50 characters"),
    password: z
        .string()
        .min(8, "Password must be at least 8 characters")
        .max(72, "Password must be at most 72 characters")
        .refine(
            (password) => /[A-Z]/.test(password) && /[a-z]/.test(password) && /[!@#$%^&*(),.?":{}|<>]/.test(password),
            { message: "Password must contain an uppercase letter, a lowercase letter and a special character" },
        ),
});

// Sign-in only checks the shape of the input; whether the password is right is up to the database.
export const SigninSchema = z.object({
    email,
    password: z.string().min(1, "Enter your password").max(72, "Password must be at most 72 characters"),
});

export const CreateRoomSchema = z.object({
    name: z.string().trim().min(3, "Room name must be at least 3 characters").max(20, "Room name must be at most 20 characters"),
});

/** The first problem in a failed parse, as a message for the user. */
export function firstIssue(error: z.ZodError) {
    return error.issues[0]?.message ?? "Invalid input";
}
