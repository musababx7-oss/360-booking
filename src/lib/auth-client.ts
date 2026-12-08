"use client";
// Better Auth on the browser: email + password, email code, phone code.
import { createAuthClient } from "better-auth/react";
import { emailOTPClient, phoneNumberClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({ plugins: [emailOTPClient(), phoneNumberClient()] });
