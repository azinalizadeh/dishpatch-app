import { z } from 'zod';
export const categories = ['main', 'side', 'salad', 'dessert', 'drinks'];
export const labels = ['Mains', 'Sides', 'Salads', 'Desserts', 'Drinks'];
export const dietaryNeeds = ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free', 'Nut-free', 'Halal'];
export function validateClaim(input) {
  const result = z.object({
    dish: z.string().trim().min(1, 'Add a dish name.').max(60, 'Use 60 characters or fewer.'),
    tags: z.array(z.enum(dietaryNeeds)).max(6).default([]).transform(values => [...new Set(values)])
  }).safeParse(input);
  return result.success ? { data: result.data } : { errors: Object.fromEntries(result.error.issues.map(i => [i.path[0], i.message])) };
}
export function validateJoin(input) {
  const result = z.object({
    name: z.string().trim().min(1, 'Add your name.').max(40, 'Use 40 characters or fewer.'),
    needs: z.array(z.enum(dietaryNeeds)).max(6).default([]).transform(values => [...new Set(values)])
  }).safeParse(input);
  return result.success ? { data: result.data } : { errors: Object.fromEntries(result.error.issues.map(i => [i.path[0], i.message])) };
}
export function validate(input) {
  const schema = z.object({
    title: z.string().trim().min(1, 'Add an event name.').max(80, 'Use 80 characters or fewer.'),
    date: z.string().refine(v => Number.isFinite(Date.parse(v)) && Date.parse(v) > Date.now(), 'Pick a date in the future.'),
    location: z.string().trim().max(200, 'Use 200 characters or fewer.').default(''),
    hostName: z.string().trim().min(1, "Add a name so guests know who's hosting.").max(40, 'Use 40 characters or fewer.'),
    slots: z.object(Object.fromEntries(categories.map(c => [c, z.number().int().min(0).max(12)])))
      .refine(v => { const n = Object.values(v).reduce((a,b) => a+b,0); return n >= 1 && n <= 40; }, 'Choose between 1 and 40 slots in total.')
  });
  const result = schema.safeParse(input);
  if (result.success) return { data: result.data };
  return { errors: Object.fromEntries(result.error.issues.map(i => [i.path[0], i.message])) };
}
