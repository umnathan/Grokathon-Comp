import { prisma } from "../lib/db";
import { clinicIsEmpty, seedClinic } from "../lib/seedClinic";

async function main() {
  if (await clinicIsEmpty()) {
    const counts = await seedClinic();
    console.log("Empty database. Seeded synthetic clinic", counts);
  } else {
    console.log("Database already has clinic data. Skipping seed.");
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
