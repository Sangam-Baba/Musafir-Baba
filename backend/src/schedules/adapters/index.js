import { packageAdapter } from "./package.adapter.js";
import { destinationAdapter } from "./destination.adapter.js";
import { categoryAdapter } from "./category.adapter.js";
import { customizedAdapter } from "./customized.adapter.js";
import { destinationSeoAdapter } from "./destinationSeo.adapter.js";
import { blogAdapter, newsAdapter } from "./article.adapter.js";
import { webPageAdapter } from "./webPage.adapter.js";
import { visaAdapter } from "./visa.adapter.js";
import { vehicleAdapter } from "./vehicle.adapter.js";
import { rentalCityPageAdapter } from "./rentalCityPage.adapter.js";
import { rentalSpecialPageAdapter } from "./rentalSpecialPage.adapter.js";
import { rentalSpecialTypeAdapter, rentalSpecialSubCategoryAdapter } from "./rentalSpecialTaxonomy.adapter.js";
import { rentalCityAdapter, vehicleTypeAdapter } from "./rentalMaster.adapter.js";

// One adapter per module. Adding blogs/news later = one new adapter here.
const ADAPTERS = {
  package: packageAdapter,
  destination: destinationAdapter,
  category: categoryAdapter,
  customized: customizedAdapter,
  "destination-seo": destinationSeoAdapter,
  blog: blogAdapter,
  news: newsAdapter,
  webpage: webPageAdapter,
  visa: visaAdapter,
  vehicle: vehicleAdapter,
  "rental-city-page": rentalCityPageAdapter,
  "rental-special-page": rentalSpecialPageAdapter,
  "rental-special-type": rentalSpecialTypeAdapter,
  "rental-special-subcategory": rentalSpecialSubCategoryAdapter,
  "rental-city": rentalCityAdapter,
  "vehicle-type": vehicleTypeAdapter,
};

export const getAdapter = (module) => ADAPTERS[module] || null;
export const allModules = () => Object.keys(ADAPTERS);
