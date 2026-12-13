"use client";

import { Briefcase } from "lucide-react";
import { ComingSoon } from "@/components/ComingSoon";

export default function PlacementsPage() {
  return (
    <ComingSoon
      moduleName="Placements."
      badge="Planned module"
      description="Placement drives, eligibility checks, and interview preparation schedules will be connected to verified placement cell records in a future release."
      upcomingFeatures={[
        "Verified campus drive listings and role-based eligibility checks",
        "Student application tracking backed by institutional records",
        "Pre-placement talk and mock-interview prep sessions",
      ]}
      icon={Briefcase}
    />
  );
}
