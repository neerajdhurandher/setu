import { SITE_DESCRIPTION, SITE_URL } from "@/lib/site";

const questions = [
  {
    question: "How do I send files from my phone to my laptop?",
    answer:
      "Connect both devices to the same Wi-Fi and open Setu in the browser on your laptop. Scan the QR code with your phone, choose your files and send. The other device approves the transfer before it starts.",
  },
  {
    question: "Do I need to install an app or create an account?",
    answer:
      "No. Setu runs in the browser on Android, iPhone, iPad, Windows, macOS and Linux, and needs no sign-up.",
  },
  {
    question: "Are my files uploaded to a cloud server?",
    answer:
      "No. Files travel directly between the two browsers over encrypted WebRTC. The server only helps the devices find each other. If you self-host Setu on your own network, the host computer relays files without saving them.",
  },
];

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Setu",
  url: `${SITE_URL}/`,
  description: SITE_DESCRIPTION,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any",
  browserRequirements: "Requires JavaScript and WebRTC",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  author: { "@type": "Person", name: "Neeraj Dhurandher" },
};

export function AboutSetu() {
  return (
    <section className="about-setu" aria-labelledby="about-setu-title">
      <h2 id="about-setu-title">Share files between devices over Wi-Fi</h2>
      <p>
        Setu is a free file sharing tool that moves photos, videos, documents,
        text and links between your phone and computer, without cables, email
        attachments or cloud storage.
      </p>
      {questions.map(({ question, answer }) => (
        <div key={question}>
          <h3>{question}</h3>
          <p>{answer}</p>
        </div>
      ))}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />
    </section>
  );
}
