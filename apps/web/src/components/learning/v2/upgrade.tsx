"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { V2HttpContracts } from "@cediah/contracts";
import type { z } from "zod";
import { createV2UpgradeClient } from "./upgrade-client";

export function AutoUpgrade({ enrollmentId, expectedVersion, targetVersionId }: {
  enrollmentId: string; expectedVersion: number; targetVersionId: z.infer<typeof V2HttpContracts.upgradeCommit.body>["targetVersionId"];
}) {
  const router = useRouter();
  const [client] = useState(() => createV2UpgradeClient(enrollmentId));
  useEffect(() => {
    let active = true;
    async function update() {
      if (client.hasPending()) await client.retry();
      else await client.commit({ expectedVersion, targetVersionId, automatic: true });
      if (active) router.refresh();
    }
    // The current version remains usable if another tab started an attempt or the network failed.
    void update().catch(() => {});
    return () => { active = false; };
  }, [client, expectedVersion, router, targetVersionId]);
  return null;
}
