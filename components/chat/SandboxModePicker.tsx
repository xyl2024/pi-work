"use client";

import { SandboxPolicySelect } from "@/components/sandbox/SandboxPolicySelect";
import type { ApprovalPolicy, SandboxMode } from "@/lib/shared/sandbox-policy";

interface Props {
  mode: SandboxMode;
  approval: ApprovalPolicy;
  onChange: (mode: SandboxMode) => void;
}

export function SandboxModePicker({ mode, approval, onChange }: Props) {
  return (
    <SandboxPolicySelect
      value={{ mode, approval }}
      onChange={(policy) => {
        if (policy.mode !== mode) onChange(policy.mode);
      }}
    />
  );
}
