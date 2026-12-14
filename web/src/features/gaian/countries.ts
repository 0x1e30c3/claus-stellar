// What each country Gaian reports is called. A code not here is shown by its
// code alone: which countries exist comes from Gaian's answer, not this map.
export const COUNTRY_NAMES: Record<string, string> = {
  AR: "Argentina",
  BO: "Bolivia",
  BR: "Brazil",
  CO: "Colombia",
  ID: "Indonesia",
  KH: "Cambodia",
  PE: "Peru",
  PH: "Philippines",
  TH: "Thailand",
  VN: "Vietnam",
};

export const countryName = (code: string) => COUNTRY_NAMES[code] ?? code;
