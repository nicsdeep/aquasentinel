import { Ecosystem } from "./ecosystem";
import { VideoHero } from "./video-hero";

/*
 * Homepage = a gateway, not a document (elimination pass, 14 Dec 2026): the owner's River Athi footage, then
 * "One connected platform" (the water journey from source to customer). Details live on their own pages.
 */
export function Home() {
  return (
    <>
      <VideoHero />
      <Ecosystem />
    </>
  );
}
