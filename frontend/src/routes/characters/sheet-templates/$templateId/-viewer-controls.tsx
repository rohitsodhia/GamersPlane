import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import clsx from "clsx";
import { errorText } from "#/lib/error-text";
import { createCharacter } from "#/queries/character";
import {
	copySheetTemplate,
	sheetTemplateQueryOptions,
	toggleSheetTemplateFavorite,
} from "#/queries/sheetTemplate";
import styles from "./-viewer-controls.module.css";

export function ViewerControls({
	templateId,
	name,
	favorited,
	margin,
}: {
	templateId: number;
	name: string;
	favorited: boolean;
	margin: number | undefined;
}) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();

	const createMutation = useMutation({
		mutationFn: () =>
			createCharacter({
				label: `${name} Character`,
				sheet_template_id: templateId,
				type: "pc",
			}),
		onSuccess: ({ id }) => {
			queryClient.invalidateQueries({ queryKey: ["characters"] });
			navigate({ to: "/characters/$characterId/edit", params: { characterId: id } });
		},
	});
	const favoriteMutation = useMutation({
		mutationFn: () => toggleSheetTemplateFavorite(templateId),
		onSuccess: ({ favorited }) => {
			queryClient.setQueryData(
				sheetTemplateQueryOptions(templateId).queryKey,
				(old) => old && { ...old, favorited },
			);
			// "My templates" lists favorited templates alongside your own.
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
		},
	});
	const copyMutation = useMutation({
		mutationFn: () => copySheetTemplate(templateId),
		onSuccess: ({ id }) => {
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
			navigate({
				to: "/characters/sheet-templates/$templateId",
				params: { templateId: id },
			});
		},
	});
	const error = createMutation.error ?? favoriteMutation.error ?? copyMutation.error;

	return (
		<>
			<div className={clsx("controls-container", styles["top-links"])}>
				<div
					className="trapezoid red-trapezoid upside-down"
					style={{ marginRight: margin }}
				>
					<button
						type="button"
						onClick={() => createMutation.mutate()}
						disabled={createMutation.isPending}
					>
						Create Character
					</button>
					<button
						type="button"
						onClick={() => copyMutation.mutate()}
						disabled={copyMutation.isPending}
					>
						Copy Template
					</button>
					<button
						type="button"
						onClick={() => favoriteMutation.mutate()}
						disabled={favoriteMutation.isPending}
						aria-pressed={favorited}
					>
						<img
							src={`/images/icons/bookmark_${favorited ? "on" : "off"}.png`}
							title={favorited ? "Unfavorite Template" : "Favorite Template"}
							alt={favorited ? "Unfavorite Template" : "Favorite Template"}
						/>
					</button>
				</div>
			</div>
			{error ? <p className="banner error-banner">{errorText(error)}</p> : null}
		</>
	);
}
