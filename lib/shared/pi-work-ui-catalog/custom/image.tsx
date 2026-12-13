import { z } from "zod";
import { defineComponent } from "@openuidev/react-lang";
import {
  Image as OpenUiImage,
  ImageBlock as OpenUiImageBlock,
  ImageGallery as OpenUiImageGallery,
} from "@openuidev/react-ui";
import { resolveImageSrc } from "../../file-link";
import { usePiWorkUiImageBase } from "./image-base";

const SOURCE_HINT = ", or a local file path such as shots/build.png";

const ImageItemSchema = z.object({
  src: z.string(),
  alt: z.string().optional(),
  details: z.string().optional(),
});

type ImageItem = z.infer<typeof ImageItemSchema>;

function PiWorkUiImage({ alt, src }: { alt: string; src?: string }) {
  const base = usePiWorkUiImageBase();
  return <OpenUiImage src={resolveImageSrc(src ?? "", base)} alt={alt} />;
}

function PiWorkUiImageBlock({ src, alt }: { src: string; alt?: string }) {
  const base = usePiWorkUiImageBase();
  return <OpenUiImageBlock src={resolveImageSrc(src, base)} alt={alt} />;
}

function PiWorkUiImageGallery({ images }: { images: ImageItem[] }) {
  const base = usePiWorkUiImageBase();
  if (images.length === 0) return null;
  return <OpenUiImageGallery images={images.map((item) => ({ ...item, src: resolveImageSrc(item.src, base) }))} />;
}

export const Image = defineComponent({
  name: "Image",
  props: z.object({
    alt: z.string(),
    src: z.string().optional(),
  }),
  description: `Image with alt text and an http(s) or data URL${SOURCE_HINT}`,
  component: ({ props }) => <PiWorkUiImage alt={props.alt} src={props.src} />,
});

export const ImageBlock = defineComponent({
  name: "ImageBlock",
  props: z.object({
    src: z.string(),
    alt: z.string().optional(),
  }),
  description: `Image block with loading state, from an http(s) or data URL${SOURCE_HINT}`,
  component: ({ props }) => <PiWorkUiImageBlock src={props.src} alt={props.alt} />,
});

export const ImageGallery = defineComponent({
  name: "ImageGallery",
  props: z.object({ images: z.array(ImageItemSchema) }),
  description: `Gallery grid of images with modal preview; each src is an http(s) or data URL${SOURCE_HINT}`,
  component: ({ props }) => <PiWorkUiImageGallery images={props.images ?? []} />,
});

export const PI_WORK_UI_IMAGE_OVERRIDES = [Image, ImageBlock, ImageGallery];
