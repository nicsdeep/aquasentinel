import Image from "next/image";

/**
 * Example photos of the parts planned for the AquaSentinel field monitoring unit (Gate C), prototyped in BenchTwin.
 * Wikimedia Commons photos under free licences, credited on each card, resized for the web. Not AquaSentinel hardware.
 */
const BY_SA = { licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/" };
const CC0 = { licence: "CC0", licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/" };

type Part = { src: string; w: number; h: number; name: string; role: string; author: string; licence: string; licenceUrl: string };

const PARTS: Part[] = [
  { src: "/sim/parts/esp32.jpg", w: 600, h: 800, name: "ESP32 board", role: "The unit's brain: reads the sensors and sends readings.", author: "Edwiyanto", ...BY_SA },
  { src: "/sim/parts/ultrasonic.jpg", w: 800, h: 533, name: "Ultrasonic level sensor", role: "Measures the distance to the water, so the tank level.", author: "Suyash Dwivedi", ...BY_SA },
  { src: "/sim/parts/float.jpg", w: 602, h: 800, name: "Float level switch", role: "Backup signal: tank full or tank low.", author: "Palagiri", ...CC0 },
  { src: "/sim/parts/watermeter.jpg", w: 600, h: 800, name: "Smart water meter", role: "Counts the water delivered and the flow.", author: "Boutboul", ...CC0 },
  { src: "/sim/parts/relay.jpg", w: 800, h: 534, name: "Relay module", role: "Reports pump running. The local controller switches the pump.", author: "Suyash Dwivedi", ...BY_SA },
  { src: "/sim/parts/adc.jpg", w: 800, h: 600, name: "ADS1115 converter", role: "Reads solar panel and battery voltage.", author: "Pradeep717", ...BY_SA },
  { src: "/sim/parts/gsm.jpg", w: 800, h: 411, name: "GSM modem", role: "Sends SMS alerts where there is no internet.", author: "Ordercrazy", ...CC0 },
  { src: "/sim/parts/lora.jpg", w: 553, h: 800, name: "LoRa radio", role: "Long-range link if the pump and tank are far apart.", author: "Cnd", ...CC0 },
];

function Credit({ p }: { p: Part }) {
  return (
    <p className="mt-1.5 text-[11px] leading-snug text-lp-body/80">
      Photo: {p.author},{" "}
      <a href={p.licenceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-lp-blue">
        {p.licence}
      </a>
      , Wikimedia Commons (resized)
    </p>
  );
}

function Photo({ p, className }: { p: Part; className: string }) {
  return (
    <div className={`flex items-center justify-center bg-lp-band ${className}`}>
      <Image src={p.src} alt={p.name} width={p.w} height={p.h} sizes="(min-width: 1024px) 320px, 50vw" className="h-full w-full object-contain" />
    </div>
  );
}

/** Device photos under the simulation (owner chose Option A "Photo grid", 12 Dec 2026). */
export function UnitParts() {
  return (
    <section className="mt-12" aria-labelledby="unit-parts-title" data-testid="unit-parts">
      <h2 id="unit-parts-title" className="lp-heading text-[clamp(26px,2.6vw,36px)] leading-tight text-lp-ink">
        The monitoring unit&apos;s parts
      </h2>
      <ul className="mt-5 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        {PARTS.map((p) => (
          <li key={p.src} className="overflow-hidden rounded-2xl border border-lp-wave bg-white">
            <Photo p={p} className="aspect-[4/3] p-2" />
            <div className="p-3">
              <p className="text-[15px] font-semibold text-lp-ink">{p.name}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-lp-body">{p.role}</p>
              <Credit p={p} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-lp-body/80">
        Example photos of the parts planned for the monitoring unit. Not AquaSentinel hardware.
      </p>
    </section>
  );
}
