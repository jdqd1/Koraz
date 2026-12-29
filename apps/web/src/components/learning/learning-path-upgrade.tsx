"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export function LearningPathUpgrade({ enrollmentId, expectedVersion, targetPathVersionId }: {
  enrollmentId: string; expectedVersion: number; targetPathVersionId: string;
}) {
  const router = useRouter();
  const receipt = useRef<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    receipt.current ??= crypto.randomUUID();
    void fetch(`/api/guided-learning/enrollments/${enrollmentId}/upgrade`, {
      body: JSON.stringify({ expectedVersion, targetPathVersionId }),
      headers: { "Content-Type": "application/json", "Idempotency-Key": receipt.current },
      method: "POST", signal: controller.signal,
    }).then(response => { if (response.ok) router.refresh(); })
      .catch(() => { /* Keep the enrolled version and retry on the next visit. */ });
    return () => controller.abort();
  }, [enrollmentId, expectedVersion, router, targetPathVersionId]);
  return null;
}
