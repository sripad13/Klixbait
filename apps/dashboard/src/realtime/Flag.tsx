const urls = import.meta.glob("../../node_modules/flag-icons/flags/4x3/??.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (cc: string | null) => cc ? names.of(cc) ?? cc : "Unknown country";
export function Flag({ cc }: { cc: string | null }) {
  const src = cc && urls[`../../node_modules/flag-icons/flags/4x3/${cc.toLowerCase()}.svg`];
  return src ? <img className="flag" src={src} alt="" width="16" height="12" /> : null;
}
