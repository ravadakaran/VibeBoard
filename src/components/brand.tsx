import Link from "next/link";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="VibeBoard home">
      <span className="brand-icon" aria-hidden="true"><i /><i /><i /></span>
      VibeBoard
    </Link>
  );
}
