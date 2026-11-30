import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { meQueryOptions } from "#/queries/me";
import { referralLinksQueryOptions } from "#/queries/referralLinks";
import { useAuthStore } from "#/stores/auth";
import styles from "./Footer.module.css";

function Footer() {
	const { data } = useSuspenseQuery(referralLinksQueryOptions);
	const token = useAuthStore((state) => state.token);
	const { data: me } = useQuery({ ...meQueryOptions, enabled: !!token });

	return (
		<footer id={styles["site-footer"]} className="page-wrap">
			<div>
				<ul>
					<li>
						<Link to="/tools">Tools</Link>
					</li>
					<li>
						<Link to="/systems">Systems</Link>
					</li>
					<li>
						<Link to="/characters">Characters</Link>
					</li>
					<li>
						<Link to="/games">Games</Link>
					</li>
					<li>
						<Link to="/forums/{-$forumId}" params={{ forumId: 0 }}>
							Forums
						</Link>
					</li>
					<li>
						<Link to="/gamers">The Gamers</Link>
					</li>
				</ul>
				<ul>
					<li>
						<Link to="/faqs">FAQs</Link>
					</li>
					<li>
						<Link to="/about">About GP</Link>
					</li>
					<li>
						<Link to="/contact">Contact Us</Link>
					</li>
					<li>
						<Link to="/privacy-policy">Privacy Policy</Link>
					</li>
					<li>
						<Link to="/community-guidelines">Community Guidelines</Link>
					</li>
				</ul>
				<ul>
					<h3>Referral Links</h3>
					{data.referralLinks.map((link) => (
						<li key={link.key}>
							<a href={link.link} target="_blank">
								{link.title}
							</a>
						</li>
					))}
					<li>
						<form
							action="https://www.paypal.com/cgi-bin/webscr"
							method="post"
							target="_top"
						>
							<input type="hidden" name="cmd" value="_s-xclick" />
							<input type="hidden" name="hosted_button_id" value="6VHQ2BP4AS7L6" />
							<input
								type="image"
								src="/images/support_us.png"
								name="submit"
								alt="Gamers' Plane Donation Link"
							/>
							<img
								alt=""
								src="https://www.paypalobjects.com/en_US/i/scr/pixel.gif"
								width="1"
								height="1"
							/>
						</form>
					</li>
					{me?.acp && (
						<li>
							<Link to="/acp">ACP</Link>
						</li>
					)}{" "}
				</ul>
			</div>
		</footer>
	);
}
export default Footer;
