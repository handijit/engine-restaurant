/**
 * The substances a menu names beside a dish that has them (Türk Gıda Kodeksi, Gıda Bilgilendirme
 * Yönetmeliği, annex 1), in its order.
 */
const ALLERGENS = Object.freeze([
  { value: "gluten", label: "Gluten" },
  { value: "crustacean", label: "Kabuklu deniz ürünü" },
  { value: "egg", label: "Yumurta" },
  { value: "fish", label: "Balık" },
  { value: "peanut", label: "Yer fıstığı" },
  { value: "soy", label: "Soya" },
  { value: "milk", label: "Süt" },
  { value: "nut", label: "Sert kabuklu meyve" },
  { value: "celery", label: "Kereviz" },
  { value: "mustard", label: "Hardal" },
  { value: "sesame", label: "Susam" },
  { value: "sulphite", label: "Sülfit" },
  { value: "lupin", label: "Acı bakla" },
  { value: "mollusc", label: "Yumuşakça" },
] as const);

export { ALLERGENS };
