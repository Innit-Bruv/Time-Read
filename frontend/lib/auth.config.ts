import type { NextAuthConfig } from "next-auth";

export function isOwner(email?: string | null) {
    const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
    return !!allowed && email?.trim().toLowerCase() === allowed;
}

export const authConfig: NextAuthConfig = {
    providers: [],
    pages: { signIn: "/auth/signin" },
    secret: process.env.NEXTAUTH_SECRET?.trim() || process.env.AUTH_SECRET?.trim(),
    trustHost: true,
    callbacks: {
        authorized({ auth }) {
            return isOwner(auth?.user?.email);
        },
    },
};
