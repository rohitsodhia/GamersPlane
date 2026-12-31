import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, useState } from "react";
import { requireAuth } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { hasPermission, meQueryOptions } from "#/queries/me";
import styles from "./acp.module.css";

export const Route = createFileRoute("/acp")({
	head: () => pageTitle("Admin Control Panel"),
	beforeLoad: requireAuth,
	loader: async ({ context }) => {
		const me = await context.queryClient
			.ensureQueryData(meQueryOptions)
			.catch(() => null);
		if (!me?.acp) {
			throw redirect({ to: "/" });
		}
	},
	component: RouteComponent,
});

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const { data: me } = useSuspenseQuery(meQueryOptions);
	const [menuOpen, setMenuOpen] = useState(false);
	const closeMenu = () => setMenuOpen(false);

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				Admin Control Panel
			</h1>

			<div
				className={clsx(styles["acp-wrapper"], "hb-margined")}
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<nav className={styles["sidebar"]} data-open={menuOpen}>
					<h2>Menu</h2>
					<button
						type="button"
						className={styles["menu-toggle"]}
						aria-expanded={menuOpen}
						aria-controls="acp-menu"
						onClick={() => setMenuOpen((open) => !open)}
					>
						Menu
						<span className={styles["menu-chevron"]} aria-hidden="true" />
					</button>
					<ul id="acp-menu" className={styles["menu-list"]}>
						{me.roleAdmin && (
							<li>
								<Link to="/acp/rbac" onClick={closeMenu}>
									Roles
								</Link>
							</li>
						)}
						{hasPermission(me, "manage_users") && (
							<li>
								<Link to="/acp/users" onClick={closeMenu}>
									Users
								</Link>
							</li>
						)}
						{hasPermission(me, "manage_faqs") && (
							<li>
								<Link to="/acp/faqs" onClick={closeMenu}>
									FAQs
								</Link>
							</li>
						)}
						{hasPermission(me, "manage_systems") && (
							<>
								<li>
									<Link to="/acp/systems" onClick={closeMenu}>
										Systems
									</Link>
								</li>
								<li>
									<Link to="/acp/publishers" onClick={closeMenu}>
										Publishers
									</Link>
								</li>
							</>
						)}
						{hasPermission(me, "manage_reports") && (
							<li>
								<Link to="/acp/reports" onClick={closeMenu}>
									Reports
								</Link>
							</li>
						)}
						{hasPermission(me, "manage_autocomplete") && (
							<li>
								<Link to="/acp/autocomplete" onClick={closeMenu}>
									Autocomplete
								</Link>
							</li>
						)}
						{me.forumModerate && (
							<li>
								<Link to="/acp/forums" onClick={closeMenu}>
									Forums
								</Link>
							</li>
						)}
					</ul>
				</nav>
				<Outlet />
			</div>
		</div>
	);
}
