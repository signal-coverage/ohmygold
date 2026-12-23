import { formSchema } from "@/lib/forms/checker";

/** There is nothing to fill in: the form only guards the button. */
export const confirmSchema = formSchema<object, object>((values) => values);
