import { z } from "zod";

// Imported for its effect: what Zod itself says about a rejected input reaches the screen, and the app is in Spanish.
z.config(z.locales.es());
