import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import PostgresAdapter from "@auth/pg-adapter";
import { Pool } from "pg";
import { authConfig, isOwner } from "@/lib/auth.config";

const pool = new Pool({
    connectionString: process.env.DATABASE_URL?.trim(),
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
});

export const { handlers, signIn, signOut, auth } = NextAuth({
    ...authConfig,
    adapter: PostgresAdapter(pool),
    providers: [
        Resend({
            apiKey: process.env.EMAIL_SERVER_PASSWORD,
            from: process.env.EMAIL_FROM || "onboarding@resend.dev",
        }),
    ],
    session: {
        strategy: "jwt",
        maxAge: 30 * 24 * 60 * 60, // 30 days
    },
    callbacks: {
        ...authConfig.callbacks,
        signIn: ({ user }) => isOwner(user.email),
    },
});
