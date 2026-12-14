"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema } from "@medicore/validation";
import type { UserRole } from "@medicore/shared-types";
import type { z } from "zod";
import { apiFetch, ApiClientError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { ErrorState } from "../../components/States";

type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginResponse {
  user: {
    id: string;
    email: string;
    role: UserRole;
    patientProfileId?: string | null;
    staffProfileId?: string | null;
    departmentId?: string | null;
  };
  accessToken: string;
  refreshToken: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema)
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<LoginResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify(values)
      });
      setSession(res.data.accessToken, res.data.refreshToken, {
        userId: res.data.user.id,
        email: res.data.user.email,
        role: res.data.user.role,
        patientProfileId: res.data.user.patientProfileId,
        staffProfileId: res.data.user.staffProfileId,
        departmentId: res.data.user.departmentId
      });
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError("Unable to reach MediCore authentication service.");
      }
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f2f7f9] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14a3b8] font-bold text-white">
            M
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sign in to MediCore</h1>
            <p className="text-xs text-slate-500">Synthetic healthcare operations portal</p>
          </div>
        </div>

        {serverError ? (
          <div className="mb-4">
            <ErrorState message={serverError} />
          </div>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(errors.email)}
              {...register("email")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#14a3b8] focus:outline-none"
              placeholder="doctor.cardio@medicore.synthetic"
            />
            {errors.email ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(errors.password)}
              {...register("password")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#14a3b8] focus:outline-none"
            />
            {errors.password ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-full bg-[#14a3b8] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496] disabled:opacity-60"
          >
            {isSubmitting ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-600">
          New synthetic patient?{" "}
          <Link href="/register" className="font-semibold text-[#0e8496] hover:underline">
            Create patient account
          </Link>
        </p>
      </div>
    </main>
  );
}
