// One <script type="application/ld+json">. Renders nothing for empty data.
// "<" is escaped so text from the admin can never close the script tag.
export default function JsonLd({ data }: { data: unknown }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
