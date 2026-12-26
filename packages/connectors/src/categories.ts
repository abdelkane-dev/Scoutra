/**
 * Métiers saisis en français ou en anglais → catégories Overture (taxonomie de l'index).
 * Hors liste : la recherche porte sur le nom et sur la catégorie saisie telle quelle.
 */
import { normalizeSearch } from '@scoutra/core';

const MAP: [RegExp, string[]][] = [
  [/\b(restaurants?|restos?|maquis)\b/, ['restaurant', 'casual_eatery', 'fast_food_restaurant']],
  [/\b(hotels?|auberges?|lodging)\b/, ['hotel', 'lodging', 'bed_and_breakfast']],
  [/\b(cafes?|coffee)\b/, ['cafe', 'coffee_shop']],
  [/\bbars?\b/, ['bar']],
  [/\b(boulang|patisser|bakery|bakeries)/, ['bakery']],
  [/\b(pharmac)/, ['pharmacy', 'pharmacy_and_drug_store']],
  [/\b(cliniques?|clinics?|sante|health)\b/, ['health_care', 'clinic', 'medical_center']],
  [/\b(hopita|hospital)/, ['hospital']],
  [/\bdenti/, ['dentist', 'dental_care']],
  [/\b(medecins?|doctors?)\b/, ['doctor', 'health_care']],
  [/\b(ecoles?|schools?|lycees?|colleges?)\b/, ['school', 'elementary_school', 'high_school']],
  [/\buniversit/, ['college_university']],
  [/\b(formations?|training)\b/, ['specialty_school', 'education']],
  [/\b(coiffe|hairdress|barbier|barber)/, ['hair_salon', 'barber', 'beauty_salon']],
  [/\b(beaute|beauty|spas?|esthetique)\b/, ['beauty_salon', 'spa']],
  [/\b(garages?|mecanique|car repair)\b/, ['automotive_repair', 'automotive_service']],
  [/\b(concessionnaires?|car dealers?)\b/, ['auto_dealer']],
  [/\b(stations? service|gas stations?)\b/, ['gas_station']],
  [/\b(supermarche|supermarket|epicerie|grocery)/, ['supermarket', 'grocery_store']],
  [
    /\b(vetements?|clothes|clothing|mode|fashion|boutiques?)\b/,
    ['clothing_store', 'fashion_boutique', 'fashion_and_apparel_store'],
  ],
  [
    /\b(electroniques?|electronics|informatique|computers?)\b/,
    ['electronics_store', 'computer_store'],
  ],
  [/\b(meubles?|furniture)\b/, ['furniture_store']],
  [/\b(quincaill|hardware|materiaux)/, ['hardware_store', 'hardware_home_and_garden_store']],
  [
    /\b(btp|construction|batiment|macon)/,
    ['building_or_construction_service', 'contractor', 'construction_service'],
  ],
  [/\b(immobili|real estate|estate agents?)/, ['real_estate_service', 'real_estate_agent']],
  [/\b(avocats?|lawyers?|juridique|notaires?)\b/, ['lawyer', 'legal_service']],
  [/\b(comptab|accountant|accounting)/, ['accountant', 'accounting_or_bookkeeping_service']],
  [/\b(assurances?|insurance)\b/, ['insurance_agency']],
  [/\b(banques?|banks?|microfinance)\b/, ['bank', 'financial_service']],
  [/\b(agences? de voyages?|tourisme|travel)\b/, ['travel_service', 'tour_operator']],
  [
    /\b(evenementiel|events?|traiteurs?|catering)\b/,
    ['event_or_party_service', 'party_and_event_planning', 'caterer'],
  ],
  [/\b(imprim|printing)/, ['printing_service']],
  [/\b(salles? de sport|gym|fitness)\b/, ['gym', 'sport_or_fitness_facility']],
  [/\b(ong|ngo|associations?)\b/, ['social_or_community_service', 'civic_organization']],
  [
    /\b(agences? (web|digitales?|de communication)|marketing|communication)\b/,
    ['media_service', 'marketing_agency', 'advertising_agency'],
  ],
  [/\b(usines?|manufacture|industrie|manufacturers?)\b/, ['manufacturer']],
  [
    /\b(transport|logisti|demenag)/,
    ['transportation_service', 'freight_or_cargo_service', 'moving_company'],
  ],
];

/** Catégories d'index correspondant à un mot-clé (vide si inconnu). */
export function indexCategoriesFor(keyword: string): string[] {
  // Code de catégorie de l'index saisi tel quel (ex. « hair_salon »).
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(keyword.trim())) return [keyword.trim()];
  const k = normalizeSearch(keyword);
  return [...new Set(MAP.filter(([re]) => re.test(k)).flatMap(([, c]) => c))];
}
