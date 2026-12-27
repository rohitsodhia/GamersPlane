import type { BasicSystem } from "#/queries/systems";

export function systemName(systems: BasicSystem[], id: string) {
	return systems.find((system) => system.id === id)?.name ?? id;
}

export function DetailRow({
	label,
	children,
	className,
}: {
	label: string;
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<div className={className}>
			<div>{label}</div>
			<div>{children}</div>
		</div>
	);
}
