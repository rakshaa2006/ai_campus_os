import React from "react";

interface StepItem {
  number: string;
  title: string;
  description: string;
}

const STEPS: StepItem[] = [
  {
    number: "01",
    title: "Choose your role",
    description: "Use a student, faculty or admin view.",
  },
  {
    number: "02",
    title: "See your updates",
    description: "Open circulars, subjects and campus tasks.",
  },
  {
    number: "03",
    title: "Ask and verify",
    description: "Get a cited answer from approved documents.",
  },
];

export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="landing-section" aria-labelledby="how-it-works-heading">
      <div className="roles-container">
        <header className="section-header">
          <h2 id="how-it-works-heading" className="roles-heading">
            <span>HOW IT WORKS</span>
          </h2>
        </header>

        <div className="steps-list">
          {STEPS.map((step) => (
            <div key={step.number} className="steps-row">
              <div className="step-meta">
                <span className="step-number">{step.number}</span>
                <h3 className="step-title">{step.title}</h3>
              </div>
              <p className="role-description">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
