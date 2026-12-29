import { DefaultSession } from "next-auth";

export interface ImpersonatedBy {
  id: string;
  name: string;
  email: string;
}

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      impersonatedBy?: ImpersonatedBy;
      mustChangePassword?: boolean;
      /** When this session signed in (ms since epoch; absent in cookies issued before it was recorded). */
      signedInAt?: number;
    } & DefaultSession["user"];
  }

  interface User {
    role: string;
    impersonatedBy?: ImpersonatedBy;
    mustChangePassword?: boolean;
    /** Set once at sign-in, kept across the daily refresh (final review M2). */
    signedInAt?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: string;
    id: string;
    impersonatedBy?: ImpersonatedBy;
    mustChangePassword?: boolean;
    /** Set once at sign-in, kept across the daily refresh (final review M2). */
    signedInAt?: number;
  }
}
