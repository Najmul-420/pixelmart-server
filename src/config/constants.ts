export const DEFAULT_CATEGORIES = [
  { name: "UI Kits & Templates", slug: "ui-kits-templates", description: "Dashboards, landing pages and design systems ready to customize." },
  { name: "Icons & Graphics", slug: "icons-graphics", description: "Crisp icon sets, vector packs and editable graphic assets." },
  { name: "Fonts & Typography", slug: "fonts-typography", description: "Display typefaces, variable fonts and typographic tools." },
  { name: "Illustrations & 3D", slug: "illustrations-3d", description: "Character sets, scenes and 3D renders with source files." },
  { name: "Photos & Mockups", slug: "photos-mockups", description: "Device mockups, textures and high-resolution photo packs." },
  { name: "Templates & Presentations", slug: "templates-presentations", description: "Pitch decks, social kits and document templates." },
  { name: "Code & Plugins", slug: "code-plugins", description: "Boilerplates, components and developer utilities." },
  { name: "Audio & Video", slug: "audio-video", description: "Motion graphics, sound packs and video templates." },
] as const;

export const FILE_TYPES = [
  "Figma",
  "PSD",
  "AI",
  "Sketch",
  "XD",
  "ZIP",
  "PDF",
  "PPTX",
  "HTML",
  "MP4",
  "WAV",
  "OTF",
  "TTF",
] as const;

export const EDITABLE_CRITICAL_FIELDS = [
  "name",
  "shortDescription",
  "description",
  "category",
  "price",
  "fileType",
  "fileSize",
  "thumbnail",
  "gallery",
  "demoUrl",
  "whatsIncluded",
  "tags",
] as const;
