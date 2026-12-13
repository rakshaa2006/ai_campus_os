import CampusIntelligenceExampleSection from "@/components/landing/CampusIntelligenceExampleSection";
import CampusScrollHero from "@/components/landing/CampusScrollHero";
import ComingSoonSection from "@/components/landing/ComingSoonSection";
import FinalCtaFooterSection from "@/components/landing/FinalCtaFooterSection";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import LandingNavbar from "@/components/landing/LandingNavbar";
import ModulesSection from "@/components/landing/ModulesSection";
import SecurityPrivacySection from "@/components/landing/SecurityPrivacySection";
import "@/styles/landing.css";

export default function Home() {
  return (
    <div className="landing">
      <LandingNavbar />
      <CampusScrollHero />
      <HowItWorksSection />
      <ModulesSection />
      <CampusIntelligenceExampleSection />
      <SecurityPrivacySection />
      <ComingSoonSection />
      <FinalCtaFooterSection />
    </div>
  );
}
