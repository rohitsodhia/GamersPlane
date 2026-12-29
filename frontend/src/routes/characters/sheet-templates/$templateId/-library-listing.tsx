import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Checkbox } from "#/components/Checkbox";
import { errorText } from "#/lib/error-text";
import {
	sheetTemplateQueryOptions,
	updateSheetTemplateStatus,
} from "#/queries/sheetTemplate";
import styles from "./-library-listing.module.css";

export function LibraryListing({
	templateId,
	isPublic,
}: {
	templateId: number;
	isPublic: boolean;
}) {
	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationFn: (listed: boolean) =>
			updateSheetTemplateStatus(templateId, listed ? "public" : "private"),
		onSuccess: (updated) => {
			queryClient.setQueryData(sheetTemplateQueryOptions(templateId).queryKey, updated);
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
		},
	});

	return (
		<div>
			<span aria-hidden="true" />
			<div className={styles["library-listing"]}>
				<Checkbox
					id="sheet-public"
					name="sheet_public"
					checked={isPublic}
					onChange={(listed) => mutation.mutate(listed)}
					disabled={mutation.isPending}
				/>
				<label htmlFor="sheet-public">List in the public library</label>
				{mutation.error ? (
					<div className="error" role="alert">
						{errorText(mutation.error)}
					</div>
				) : null}
			</div>
		</div>
	);
}
