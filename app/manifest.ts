import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hasa",
    short_name: "Hasa",
    description: "Weekly lessons and honest quizzes for teachers and their classes.",
    start_url: "/",
    display: "standalone",
    background_color: "#F7F1E6",
    theme_color: "#f5efe3",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
