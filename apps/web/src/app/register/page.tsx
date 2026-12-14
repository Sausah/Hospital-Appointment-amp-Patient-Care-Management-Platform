"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { registerPatientAccountSchema } from "@medicore/validation";
import type { UserRole } from "@medicore/shared-types";
import type { z } from "zod";
import { apiFetch, ApiClientError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { ErrorState } from "../../components/States";

type RegisterFormValues = z.infer<typeof registerPatientAccountSchema>;

interface RegisterResponse {
  user: {
    id: string;
    email: string;
    role: UserRole;
    patientProfileId: string;
  };
  accessToken: string;
  refreshToken: string;
}

export default function RegisterPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerPatientAccountSchema),
    defaultValues: {
      gender: "PREFER_NOT_TO_SAY",
      bloodGroup: "UNKNOWN"
    }
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<RegisterResponse>("/auth/register", {
        method: "POST",
        body: JSON.stringify(values)
      });
      setSession(res.data.accessToken, res.data.refreshToken, {
        userId: res.data.user.id,
        email: res.data.user.email,
        role: res.data.user.role,
        patientProfileId: res.data.user.patientProfileId
      });
      router.push("/dashboard");
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : "Registration failed.");
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f2f7f9] px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Synthetic Patient Registration</h1>
        <p className="mt-1 text-xs text-slate-500">
          Use synthetic test details only. Never enter real patient PII or clinical information.
        </p>

        {serverError ? (
          <div className="mt-4">
            <ErrorState message={serverError} />
          </div>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="firstName" className="block text-xs font-semibold text-slate-700">
              First Name
            </label>
            <input
              id="firstName"
              {...register("firstName")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.firstName ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.firstName.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="lastName" className="block text-xs font-semibold text-slate-700">
              Last Name
            </label>
            <input
              id="lastName"
              {...register("lastName")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.lastName ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.lastName.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              {...register("email")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.email ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
              Password (10+ chars, mixed case, number &amp; symbol)
            </label>
            <input
              id="password"
              type="password"
              {...register("password")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.password ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="dateOfBirth" className="block text-xs font-semibold text-slate-700">
              Date of Birth
            </label>
            <input
              id="dateOfBirth"
              type="date"
              {...register("dateOfBirth")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.dateOfBirth ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.dateOfBirth.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="gender" className="block text-xs font-semibold text-slate-700">
              Gender
            </label>
            <select
              id="gender"
              {...register("gender")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
              <option value="NON_BINARY">Non-binary</option>
              <option value="OTHER">Other</option>
              <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
            </select>
          </div>

          <div>
            <label htmlFor="phone" className="block text-xs font-semibold text-slate-700">
              Phone
            </label>
            <input
              id="phone"
              {...register("phone")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.phone ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.phone.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="address" className="block text-xs font-semibold text-slate-700">
              Address
            </label>
            <input
              id="address"
              {...register("address")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.address ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.address.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="emergencyContactName" className="block text-xs font-semibold text-slate-700">
              Emergency Contact Name
            </label>
            <input
              id="emergencyContactName"
              {...register("emergencyContactName")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.emergencyContactName ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.emergencyContactName.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="emergencyContactPhone" className="block text-xs font-semibold text-slate-700">
              Emergency Contact Phone
            </label>
            <input
              id="emergencyContactPhone"
              {...register("emergencyContactPhone")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.emergencyContactPhone ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{errors.emergencyContactPhone.message}</p>
            ) : null}
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-full bg-[#14a3b8] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496] disabled:opacity-60"
            >
              {isSubmitting ? "Creating account..." : "Register Synthetic Patient"}
            </button>
          </div>
        </form>

        <p className="mt-4 text-center text-xs text-slate-600">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-[#0e8496] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
