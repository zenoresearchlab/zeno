export type FeatureGuide = {
  id: string;
  aliases?: string[];
  route: "/app" | "/app/activity" | "/dashboard" | `/dashboard/${"gateway" | "engine" | "contracts" | "sdk" | "settings"}`;
  icon: string;
  name: string;
  status: string;
  purpose: string;
  steps: string[];
  note?: string;
};
