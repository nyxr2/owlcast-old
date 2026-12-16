import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { WandIcon, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { PublicNavbar } from "@/components/owlcast/PublicNavbar"
import { SiteFooter } from "@/components/owlcast/SiteFooter";

const FAQ_ITEMS = [
  {
    q: "How do I get access to Nyxhost?",
    a: "Create a free account from the Sign In page using your email address and password. No invitation or approval is required.",
  },
  {
    q: "Is Nyxhost safe for my Discord account?",
    a: "Yes. Nyxhost adds natural random timing around your delay, simulates a short typing indicator before posting, automatically waits out channel slowmodes and cooldowns, and pauses immediately if Discord ever asks for verification.",
  },
  {
    q: "Do my campaigns keep running if I close my browser?",
    a: "Yes. Once you start a campaign, your schedule and settings stay saved on the server until you click Pause or Delete.",
  },
  {
    q: "How do I find my Discord token and target Channel IDs?",
    a: "Open the Docs page or click Tutorial on your dashboard for a quick step-by-step guide. In short: copy your authorization token from browser DevTools (Network tab) and enable Developer Mode in Discord to right-click any channel and Copy Channel ID.",
  },
  {
    q: "Can I rotate different messages and send to multiple channels?",
    a: "Yes. You can add up to 10 message variations in Rotation (random order) or Sequence (in order) mode, and paste multiple Channel IDs (one per line) in a single campaign.",
  },
  {
    q: "What is the difference between Unlimited and a daily message limit?",
    a: "Every account starts with unlimited daily usage. The dashboard shows your activity and resets its daily counter automatically at midnight.",
  },
  {
    q: "Does my free account expire?",
    a: "No. Free accounts do not have an expiration date.",
  },
] as const;

export const Route = createFileRoute("/faq")({
  head: () => ({
    meta: [
      { title: "FAQ — Nyxhost" },
      {
        name: "description",
        content: "Frequently asked questions about free Nyxhost accounts, account safety, campaigns, and daily limits.",
      },
      { property: "og:title", content: "Frequently Asked Questions — Nyxhost" },
      {
        property: "og:description",
        content: "Quick answers about getting started, account safety, campaigns, and daily limits.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FaqPage,
});

function FaqPage() {
  const branding = useSiteBranding();
  const [openIdx, setOpenIdx] = useState(0);

  return (
    <div className="app-shell">
      <PublicNavbar page="faq" />
      <main className="main-container" style={{ maxWidth: 820 }}>
        <section className="card card-highlight">
          <div className="pill-tag">
            <WandIcon size={13} />
            Help Center
          </div>
          <h1 className="card-title" style={{ fontSize: 24, marginBottom: 6 }}>
            Frequently Asked Questions
          </h1>
          <p className="card-subtitle">
            Quick answers about getting started, account safety, campaigns, and daily limits.
          </p>
        </section>

        <section className="card">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={idx} className="accordion">
                <button
                  type="button"
                  className="accordion-trigger"
                  onClick={() => setOpenIdx(isOpen ? -1 : idx)}
                >
                  <span>{item.q}</span>
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {isOpen && <div className="accordion-body">{item.a}</div>}
              </div>
            );
          })}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}