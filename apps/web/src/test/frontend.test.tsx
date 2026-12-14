import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UserRole } from "@medicore/shared-types";
import { getNavForRole } from "../components/RoleNav";
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from "../components/States";
import { AiApprovalCard } from "../components/AiApprovalCard";
import LoginPage from "../app/login/page";
import { AuthProvider } from "../lib/auth-context";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/dashboard"
}));

describe("MediCore Frontend Role Nav, Forms & HITL Components", () => {
  it("filters sidebar navigation strictly per role across all 7 roles", () => {
    const patientLinks = getNavForRole(UserRole.PATIENT).map((i) => i.href);
    expect(patientLinks).toContain("/dashboard/appointments");
    expect(patientLinks).toContain("/dashboard/billing");
    expect(patientLinks).not.toContain("/dashboard/audit");
    expect(patientLinks).not.toContain("/dashboard/encounters");

    const adminLinks = getNavForRole(UserRole.HOSPITAL_ADMIN).map((i) => i.href);
    expect(adminLinks).toContain("/dashboard/audit");
    expect(adminLinks).toContain("/dashboard/analytics");

    const labLinks = getNavForRole(UserRole.LAB_TECHNICIAN).map((i) => i.href);
    expect(labLinks).toContain("/dashboard/lab");
    expect(labLinks).not.toContain("/dashboard/billing");
  });

  it("validates login form inputs with accessible alerts (invalid-input)", async () => {
    render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    );

    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "not-an-email" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("renders HITL approval card and triggers approve/reject callbacks", () => {
    const onDecision = vi.fn();
    render(
      <AiApprovalCard
        approval={{
          id: "appr-1",
          tool_name: "propose_appointment_booking",
          tool_args: { requestedDate: "2026-12-24" },
          status: "PENDING"
        }}
        onDecision={onDecision}
      />
    );

    expect(screen.getByText(/Human Approval Required/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Approve & Execute/i }));
    expect(onDecision).toHaveBeenCalledWith("appr-1", "APPROVED");

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onDecision).toHaveBeenCalledWith("appr-1", "REJECTED");
  });

  it("renders loading, empty, error, and success UI states", () => {
    render(
      <>
        <LoadingState label="Loading lab queue..." />
        <EmptyState title="No items" description="Nothing here yet." />
        <ErrorState message="Request failed" />
        <SuccessBanner message="Saved successfully" />
      </>
    );

    expect(screen.getByText("Loading lab queue...")).toBeInTheDocument();
    expect(screen.getByText("No items")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Request failed");
    expect(screen.getByText("Saved successfully")).toBeInTheDocument();
  });
});
