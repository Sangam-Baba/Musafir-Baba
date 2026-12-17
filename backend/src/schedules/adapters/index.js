import { packageAdapter } from "./package.adapter.js";
import { destinationAdapter } from "./destination.adapter.js";
import { categoryAdapter } from "./category.adapter.js";
import { customizedAdapter } from "./customized.adapter.js";
import { destinationSeoAdapter } from "./destinationSeo.adapter.js";

// One adapter per module. Adding blogs/news later = one new adapter here.
const ADAPTERS = {
  package: packageAdapter,
  destination: destinationAdapter,
  category: categoryAdapter,
  customized: customizedAdapter,
  "destination-seo": destinationSeoAdapter,
};

export const getAdapter = (module) => ADAPTERS[module] || null;
export const allModules = () => Object.keys(ADAPTERS);
