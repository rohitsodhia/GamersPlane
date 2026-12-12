import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, type FormEvent, useRef, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { ComboBox } from "#/components/ComboBox";
import { ConfirmDialog } from "#/components/ConfirmDialog";
import { Select } from "#/components/Select";
import { ApiError } from "#/lib/api";
import { systemLogoUrl } from "#/lib/logos";
import { useHbMargined } from "#/lib/use-hb-margined";
import { createGenre, type Genre, genresQueryOptions } from "#/queries/genres";
import {
	createPublisher,
	type Publisher,
	publisherErrorMessage,
	publishersQueryOptions,
} from "#/queries/publishers";
import {
	type AcpSystem,
	createSystem,
	deleteSystemLogo,
	systemErrorMessage,
	updateSystem,
	uploadSystemLogo,
} from "#/queries/systems";
import styles from "./-system-form.module.css";
import {
	BASIC_LABEL_MAX,
	BASIC_URL_MAX,
	followSortName,
	GENRE_MAX,
	ID_HINT,
	MAX_BASICS,
	moveItem,
	NAME_MAX,
	PUBLISHER_WEBSITE_MAX,
	removeItem,
	validateBasicRow,
	validateHttpUrl,
	validateLogoFile,
	validateRequiredName,
	validateSystemId,
} from "./-system-form-logic";

const REQUIRED_SYSTEM_ID = "custom";

type BasicRow = { key: number; label: string; url: string };

function FieldError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return <div className="error">{message}</div>;
}

const byName = <T,>(getName: (item: T) => string) => {
	return (a: T, b: T) => getName(a).localeCompare(getName(b));
};

export function SystemForm({ system }: { system?: AcpSystem }) {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const { data: publishers } = useSuspenseQuery(publishersQueryOptions);
	const { data: genres } = useSuspenseQuery(genresQueryOptions);

	const isEdit = system !== undefined;
	const isCustom = system?.id === REQUIRED_SYSTEM_ID;

	const nextRowKey = useRef(system?.basics.length ?? 0);
	const [id, setId] = useState(system?.id ?? "");
	const [name, setName] = useState(system?.name ?? "");
	const [sortName, setSortName] = useState(system?.sort_name ?? "");
	const [publisherId, setPublisherId] = useState(
		system ? String(system.publisher_id) : "",
	);
	const [genreIds, setGenreIds] = useState<number[]>(
		system?.genres.map((g) => g.id) ?? [],
	);
	const [basics, setBasics] = useState<BasicRow[]>(
		system?.basics.map((b, i) => ({ key: i, ...b })) ?? [],
	);
	const [enabled, setEnabled] = useState(system?.enabled ?? true);
	const [submitted, setSubmitted] = useState(false);
	const [saved, setSaved] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const idError = isEdit ? undefined : validateSystemId(id);
	const nameError = validateRequiredName(name, "Name");
	const sortNameError = validateRequiredName(sortName, "Sort name");
	const publisherError = publisherId ? undefined : "Publisher is required.";
	const basicErrors = basics.map(validateBasicRow);
	const basicsListError =
		basics.length > MAX_BASICS ? `At most ${MAX_BASICS} links are allowed.` : undefined;
	const hasErrors =
		!!idError ||
		!!nameError ||
		!!sortNameError ||
		!!publisherError ||
		!!basicsListError ||
		basicErrors.some((e) => e.label || e.url);

	const invalidateSystems = async () => {
		await queryClient.invalidateQueries({ queryKey: ["acp", "systems"] });
		await queryClient.invalidateQueries({ queryKey: ["systems"] });
	};

	const save = useMutation({
		mutationFn: async () => {
			const body = {
				name: name.trim(),
				sort_name: sortName.trim(),
				publisher_id: Number(publisherId),
				genre_ids: genreIds,
				basics: basics.map(({ label, url }) => ({
					label: label.trim(),
					url: url.trim(),
				})),
				enabled: isCustom ? true : enabled,
			};
			return system
				? updateSystem({ id: system.id, ...body })
				: createSystem({ id, ...body });
		},
		onSuccess: async (result) => {
			setError(null);
			await invalidateSystems();
			if (isEdit) {
				setSaved(true);
			} else {
				navigate({ to: "/acp/systems/$systemId", params: { systemId: result.id } });
			}
		},
		onError: (e) => {
			setSaved(false);
			setError(systemErrorMessage(e));
		},
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setSaved(false);
		if (hasErrors) {
			setError("Fix the highlighted fields and try again.");
			return;
		}
		setError(null);
		save.mutate();
	};

	const changeName = (next: string) => {
		setSortName(followSortName(name, sortName, next));
		setName(next);
		setSaved(false);
	};

	const sortedPublishers = [...publishers].sort(byName((p: Publisher) => p.name));
	const selectedGenres = genreIds
		.map((gid) => genres.find((g) => g.id === gid))
		.filter((g): g is Genre => g !== undefined)
		.sort(byName((g) => g.genre));
	const availableGenres = genres.filter((g) => !genreIds.includes(g.id));

	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				{isEdit ? `Edit System: ${system.name}` : "New System"}
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<Link to="/acp/systems" className={styles["back"]}>
					&laquo; Back to systems
				</Link>

				<form className={styles["form"]} onSubmit={submit} noValidate>
					{error && <p className="banner error-banner">{error}</p>}
					{saved && <p className="banner success-banner">Saved.</p>}

					<div className={styles["field"]}>
						<label htmlFor="system-id">ID</label>
						<input
							id="system-id"
							type="text"
							autoComplete="off"
							maxLength={20}
							value={id}
							disabled={isEdit}
							onChange={(e) => setId(e.target.value)}
						/>
						<span className={styles["hint"]}>
							{isEdit ? "The ID can't be changed." : ID_HINT}
						</span>
						{submitted && <FieldError message={idError} />}
					</div>

					<div className={styles["field"]}>
						<label htmlFor="system-name">Name</label>
						<input
							id="system-name"
							type="text"
							autoComplete="off"
							maxLength={NAME_MAX}
							value={name}
							onChange={(e) => changeName(e.target.value)}
						/>
						{submitted && <FieldError message={nameError} />}
					</div>

					<div className={styles["field"]}>
						<label htmlFor="system-sort-name">Sort name</label>
						<input
							id="system-sort-name"
							type="text"
							autoComplete="off"
							maxLength={NAME_MAX}
							value={sortName}
							onChange={(e) => {
								setSortName(e.target.value);
								setSaved(false);
							}}
						/>
						<span className={styles["hint"]}>Follows the name until you edit it.</span>
						{submitted && <FieldError message={sortNameError} />}
					</div>

					<div className={styles["field"]}>
						<label id="system-publisher-label" htmlFor="system-publisher">
							Publisher
						</label>
						<Select
							id="system-publisher"
							ariaLabelledBy="system-publisher-label"
							name="publisher_id"
							items={sortedPublishers}
							getId={(p: Publisher) => String(p.id)}
							getLabel={(p: Publisher) => p.name}
							selectedId={publisherId}
							onChange={(next) => {
								setPublisherId(next);
								setSaved(false);
							}}
						/>
						{submitted && <FieldError message={publisherError} />}
						<NewPublisher
							onCreated={async (publisher) => {
								await queryClient.invalidateQueries({ queryKey: ["publishers"] });
								setPublisherId(String(publisher.id));
								setSaved(false);
							}}
						/>
					</div>

					<div className={styles["field"]}>
						<label htmlFor="system-genres">Genres</label>
						<ComboBox
							id="system-genres"
							name="genre_search"
							items={availableGenres}
							getId={(g: Genre) => String(g.id)}
							getLabel={(g: Genre) => g.genre}
							selectedId={null}
							clearOnBlur
							onChange={(gid, { clear }) => {
								if (gid === null) return;
								setGenreIds((prev) => [...prev, Number(gid)]);
								setSaved(false);
								clear();
							}}
						/>
						{selectedGenres.length > 0 && (
							<ul className={styles["chips"]}>
								{selectedGenres.map((g) => (
									<li key={g.id}>
										{g.genre}{" "}
										<button
											type="button"
											aria-label={`Remove ${g.genre}`}
											onClick={() => {
												setGenreIds((prev) => prev.filter((gid) => gid !== g.id));
												setSaved(false);
											}}
										>
											[ - ]
										</button>
									</li>
								))}
							</ul>
						)}
						<NewGenre
							onCreated={async (genre) => {
								await queryClient.invalidateQueries({ queryKey: ["genres"] });
								setGenreIds((prev) =>
									prev.includes(genre.id) ? prev : [...prev, genre.id],
								);
								setSaved(false);
							}}
						/>
					</div>

					<fieldset className={styles["basics"]}>
						<legend>Links</legend>
						<span className={styles["hint"]}>
							Shown on the system page, in this order (for example, &ldquo;Core Book
							(DTRPG)&rdquo;).
						</span>
						{basics.map((row, index) => (
							<div key={row.key} className={styles["basic-row"]}>
								<div className={styles["basic-inputs"]}>
									<div className={styles["field"]}>
										<input
											type="text"
											aria-label={`Link ${index + 1} label`}
											placeholder="Label"
											autoComplete="off"
											maxLength={BASIC_LABEL_MAX}
											value={row.label}
											onChange={(e) => {
												setBasics((prev) =>
													prev.map((r) =>
														r.key === row.key ? { ...r, label: e.target.value } : r,
													),
												);
												setSaved(false);
											}}
										/>
										{submitted && <FieldError message={basicErrors[index].label} />}
									</div>
									<div className={styles["field"]}>
										<input
											type="text"
											aria-label={`Link ${index + 1} URL`}
											placeholder="https://"
											autoComplete="off"
											maxLength={BASIC_URL_MAX}
											value={row.url}
											onChange={(e) => {
												setBasics((prev) =>
													prev.map((r) =>
														r.key === row.key ? { ...r, url: e.target.value } : r,
													),
												);
												setSaved(false);
											}}
										/>
										{submitted && <FieldError message={basicErrors[index].url} />}
									</div>
								</div>
								<div className={styles["row-actions"]}>
									<button
										type="button"
										disabled={index === 0}
										onClick={() => {
											setBasics((prev) => moveItem(prev, index, -1));
											setSaved(false);
										}}
									>
										Move up
									</button>
									<button
										type="button"
										disabled={index === basics.length - 1}
										onClick={() => {
											setBasics((prev) => moveItem(prev, index, 1));
											setSaved(false);
										}}
									>
										Move down
									</button>
									<button
										type="button"
										onClick={() => {
											setBasics((prev) => removeItem(prev, index));
											setSaved(false);
										}}
									>
										Remove
									</button>
								</div>
							</div>
						))}
						<div>
							<button
								type="button"
								className="skew-btn"
								disabled={basics.length >= MAX_BASICS}
								onClick={() => {
									setBasics((prev) => [
										...prev,
										{ key: nextRowKey.current++, label: "", url: "" },
									]);
									setSaved(false);
								}}
							>
								Add link
							</button>
						</div>
						{submitted && <FieldError message={basicsListError} />}
					</fieldset>

					<div className={styles["field"]}>
						<div className={styles["inline"]}>
							<Checkbox
								id="system-enabled"
								name="enabled"
								checked={isCustom ? true : enabled}
								disabled={isCustom}
								onChange={(checked) => {
									setEnabled(checked);
									setSaved(false);
								}}
							/>
							<label htmlFor="system-enabled">Enabled</label>
						</div>
						{isCustom && (
							<span className={styles["hint"]}>
								The custom system is required by character sheets and games, so it can't
								be disabled.
							</span>
						)}
					</div>

					<div className={styles["actions"]}>
						<button type="submit" className="skew-btn" disabled={save.isPending}>
							Save
						</button>
					</div>
				</form>

				<section className={styles["logo-section"]}>
					<h3>Logo</h3>
					{system ? (
						<LogoEditor system={system} onChanged={invalidateSystems} />
					) : (
						<p className={styles["hint"]}>
							A logo can be added after the system is created.
						</p>
					)}
				</section>
			</div>
		</div>
	);
}

function NewPublisher({
	onCreated,
}: {
	onCreated: (publisher: Publisher) => Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [website, setWebsite] = useState("");
	const [error, setError] = useState<string | null>(null);

	const create = useMutation({
		mutationFn: createPublisher,
		onSuccess: async (publisher) => {
			await onCreated(publisher);
			setOpen(false);
			setName("");
			setWebsite("");
			setError(null);
		},
		onError: (e) => setError(publisherErrorMessage(e)),
	});

	const add = () => {
		const nameError = validateRequiredName(name, "Publisher name");
		const websiteError = website.trim()
			? validateHttpUrl(website, PUBLISHER_WEBSITE_MAX)
			: undefined;
		if (nameError || websiteError) {
			setError(nameError ?? websiteError ?? null);
			return;
		}
		setError(null);
		create.mutate({ name: name.trim(), website: website.trim() || null });
	};

	return (
		<div className={styles["inline-add"]}>
			<button
				type="button"
				onClick={() => setOpen((prev) => !prev)}
				aria-expanded={open}
			>
				{open ? "Cancel new publisher" : "Add new publisher"}
			</button>
			{open && (
				<div className={styles["inline-add-fields"]}>
					{error && <p className="banner error-banner">{error}</p>}
					<input
						type="text"
						aria-label="New publisher name"
						placeholder="Name"
						autoComplete="off"
						maxLength={NAME_MAX}
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<input
						type="text"
						aria-label="New publisher website"
						placeholder="Website (https://)"
						autoComplete="off"
						maxLength={PUBLISHER_WEBSITE_MAX}
						value={website}
						onChange={(e) => setWebsite(e.target.value)}
					/>
					<div>
						<button
							type="button"
							className="skew-btn"
							disabled={create.isPending}
							onClick={add}
						>
							Add
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

function NewGenre({ onCreated }: { onCreated: (genre: Genre) => Promise<void> }) {
	const [genre, setGenre] = useState("");
	const [error, setError] = useState<string | null>(null);

	const create = useMutation({
		mutationFn: createGenre,
		onSuccess: async (created) => {
			await onCreated(created);
			setGenre("");
			setError(null);
		},
		onError: (e) => {
			if (e instanceof ApiError && (e.status === 409 || e.status === 422)) {
				const details = e.errors.map((err) => err.detail).filter(Boolean);
				setError(details.join(" ") || "The genre couldn't be added.");
			} else {
				setError("Something went wrong. Please try again.");
			}
		},
	});

	const add = () => {
		const trimmed = genre.trim();
		if (!trimmed) {
			setError("Genre name is required.");
			return;
		}
		if (trimmed.length > GENRE_MAX) {
			setError(`Genre must be ${GENRE_MAX} characters or fewer.`);
			return;
		}
		setError(null);
		create.mutate(trimmed);
	};

	return (
		<div className={styles["inline-add"]}>
			{error && <p className="banner error-banner">{error}</p>}
			<div className={styles["inline-row"]}>
				<input
					type="text"
					aria-label="New genre"
					placeholder="New genre"
					autoComplete="off"
					maxLength={GENRE_MAX}
					value={genre}
					onChange={(e) => setGenre(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							add();
						}
					}}
				/>
				<button
					type="button"
					className="skew-btn"
					disabled={create.isPending}
					onClick={add}
				>
					Add
				</button>
			</div>
		</div>
	);
}

function LogoEditor({
	system,
	onChanged,
}: {
	system: AcpSystem;
	onChanged: () => Promise<void>;
}) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [file, setFile] = useState<File | null>(null);
	const [version, setVersion] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [confirmingRemove, setConfirmingRemove] = useState(false);

	const resetInput = () => {
		setFile(null);
		if (inputRef.current) inputRef.current.value = "";
	};

	const upload = useMutation({
		mutationFn: uploadSystemLogo,
		onSuccess: async () => {
			setError(null);
			setVersion(Date.now());
			resetInput();
			await onChanged();
		},
		onError: (e) => setError(systemErrorMessage(e)),
	});

	const remove = useMutation({
		mutationFn: deleteSystemLogo,
		onSuccess: async () => {
			setError(null);
			await onChanged();
		},
		onError: (e) => setError(systemErrorMessage(e)),
	});

	return (
		<div className={styles["logo-editor"]}>
			{error && <p className="banner error-banner">{error}</p>}
			{system.has_logo ? (
				<img
					className={styles["logo-preview"]}
					src={`${systemLogoUrl(system.id)}?v=${version}`}
					alt={`${system.name} logo`}
				/>
			) : (
				<p className={styles["hint"]}>No logo yet.</p>
			)}
			<input
				ref={inputRef}
				type="file"
				accept="image/png,image/jpeg,image/webp"
				aria-label="Logo file"
				onChange={(e) => {
					const chosen = e.target.files?.[0] ?? null;
					const problem = chosen ? validateLogoFile(chosen) : undefined;
					if (problem) {
						setError(problem);
						resetInput();
						return;
					}
					setError(null);
					setFile(chosen);
				}}
			/>
			<span className={styles["hint"]}>PNG, JPEG, or WebP, up to 2MB.</span>
			<div className={styles["actions"]}>
				<button
					type="button"
					className="skew-btn"
					disabled={!file || upload.isPending}
					onClick={() => file && upload.mutate({ id: system.id, file })}
				>
					{system.has_logo ? "Replace logo" : "Upload logo"}
				</button>
				{system.has_logo && (
					<button
						type="button"
						className="skew-btn"
						disabled={remove.isPending}
						onClick={() => setConfirmingRemove(true)}
					>
						Remove logo
					</button>
				)}
			</div>
			<ConfirmDialog
				isOpen={confirmingRemove}
				onOpenChange={setConfirmingRemove}
				message="Remove this system's logo?"
				label="Confirm remove logo"
				onConfirm={() => remove.mutate(system.id)}
			/>
		</div>
	);
}
