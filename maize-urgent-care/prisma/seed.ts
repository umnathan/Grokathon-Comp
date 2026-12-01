import { prisma } from "../lib/db";
import { seedClinic } from "../lib/seedClinic";

seedClinic()
  .then((counts) => {
    console.log("Seeded synthetic clinic", counts);
    return prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
