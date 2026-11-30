import { CreateEditRentalSpecialPage } from "@/components/admin/CreateEditRentalSpecialPage";

// Edit a /rental/{special-type}/{sub-category} page
export default async function EditRentalSpecialComboPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <CreateEditRentalSpecialPage id={id} combo />
    </div>
  );
}
