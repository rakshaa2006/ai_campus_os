import React from "react";
import {
  Megaphone,
  Calendar,
  Search,
  ClipboardList,
  BookOpenCheck,
  Briefcase,
} from "lucide-react";

interface ModuleItem {
  title: string;
  description: string;
  Icon: React.ComponentType<{ strokeWidth?: number; className?: string }>;
}

const MODULES: ModuleItem[] = [
  {
    title: "VTU Circulars",
    description: "Deadlines, exam notices and college updates in one place.",
    Icon: Megaphone,
  },
  {
    title: "Engineering Subjects",
    description: "Keep study resources and subject updates organized.",
    Icon: Calendar,
  },
  {
    title: "CampusFind",
    description: "Report a lost item or help it reach its owner.",
    Icon: Search,
  },
  {
    title: "Service Requests",
    description: "Submit a request and follow every status update.",
    Icon: ClipboardList,
  },
  {
    title: "Campus Intelligence",
    description: "Answers cited from approved college documents.",
    Icon: BookOpenCheck,
  },
  {
    title: "Placements",
    description: "Drives, eligibility rules and application status in one register.",
    Icon: Briefcase,
  },
];

export default function ModulesSection() {
  return (
    <section id="modules" className="landing-section" aria-labelledby="modules-heading">
      <div className="roles-container">
        <header className="section-header">
          <h2 id="modules-heading" className="roles-heading">
            <span>MODULES</span>
          </h2>
        </header>

        <div className="modules-grid">
          {MODULES.map((mod) => {
            const IconComponent = mod.Icon;
            return (
              <article key={mod.title} className="module-card">
                <div className="module-icon" aria-hidden="true">
                  <IconComponent strokeWidth={1.75} />
                </div>
                <h3 className="module-title">{mod.title}</h3>
                <p className="module-description">{mod.description}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
