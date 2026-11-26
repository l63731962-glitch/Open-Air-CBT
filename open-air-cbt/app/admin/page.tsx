import { notFound } from "next/navigation";
import AdminDashboard from "@/components/AdminDashboard";
import { getAuth } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Owner dashboard | OPEN AIR CBT", robots: { index: false, follow: false } };

// Only the owner's email gets past this check; everyone else sees the normal 404 page.
export default async function Page() {
  const a = await getAuth();
  if (!a?.isAdmin) notFound();
  return <AdminDashboard />;
}
