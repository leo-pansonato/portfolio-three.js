import { ReactNode, useLayoutEffect, useRef } from "react";

import "./score.css";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { RunRecord } from "../../game/progress/progress";
import { COMBO_TIME, LIGHT_HITS, LIVES, RUN_MODES } from "../../game/scoring/rules";
import type ScoreRun from "../../game/scoring/ScoreRun";
import ClassBadge from "../ClassBadge";
import type HudStore from "../HudStore";
import {
	END_NAMES,
	formatClock,
	formatMultiplier,
	formatPoints,
	PASS_NAMES,
	recordProgress,
	RunSummary,
	ScoreView,
} from "./scoreView";

/** Lugares na lista das melhores corridas */
const BOARD_ROWS = 3;

interface LiveProps {
	store: HudStore;
	/** Lido a cada quadro, sem render; precisa ser uma função fixa */
	read: (run: ScoreRun) => string;
}

function Live({ store, read }: LiveProps) {
	const ref = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		let shown = "";
		const write = () => {
			const text = store.run ? read(store.run) : "";
			if (text !== shown && ref.current) ref.current.textContent = shown = text;
		};
		write();
		return store.onFrame(write);
	}, [store, read]);
	return <span ref={ref} />;
}

const readCombo = (run: ScoreRun) => formatMultiplier(run.combo);
const readSpeed = (run: ScoreRun) => formatMultiplier(run.speedMultiplier);
const readComboTime = (run: ScoreRun) => formatClock(run.comboTime);
const readTotal = (run: ScoreRun) => formatMultiplier(run.multiplier);
const readPoints = (run: ScoreRun) => formatPoints(run.points);
const readTimeLeft = (run: ScoreRun) => formatClock(run.timeLeft ?? 0);

/** Linha no alto do placar: quanto resta do combo */
function ComboLine({ store }: { store: HudStore }) {
	const ref = useRef<HTMLElement>(null);
	useLayoutEffect(
		() =>
			store.onFrame(() => {
				const left = (store.run?.comboTime ?? 0) / COMBO_TIME;
				if (ref.current) ref.current.style.transform = `scaleX(${left.toFixed(3)})`;
			}),
		[store],
	);
	return <i ref={ref} className="score-line" />;
}

/** Parte roxa da barra de pontos: cresce até o recorde do carro */
function RecordFill({ store }: { store: HudStore }) {
	const ref = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const write = () => {
			const { run } = store;
			if (!run || !ref.current) return;
			const filled = recordProgress(run.points, store.getState().carRecords[run.mode]);
			ref.current.style.transform = `scaleX(${filled.toFixed(4)})`;
		};
		write();
		return store.onFrame(write);
	}, [store]);
	return <i ref={ref} />;
}

function Blocks({ kind, total, left, children }: { kind: string; total: number; left: number; children: ReactNode }) {
	return (
		<div className={`score-side score-side--${kind}`}>
			<svg viewBox="0 0 16 16" aria-hidden="true">
				{children}
			</svg>
			{Array.from({ length: total }, (_, i) => (
				<i key={i} data-on={i >= total - left} />
			))}
		</div>
	);
}

function Stat({ label, ...live }: LiveProps & { label: string }) {
	return (
		<div className="score-stat">
			<Live {...live} />
			<small>{label}</small>
		</div>
	);
}

/** Placar da corrida de pontos, no alto da tela */
export default function ScorePanel({ store, score }: { store: HudStore; score: ScoreView }) {
	const { shoulder, lastPass } = score;
	return (
		<section className="score" data-shoulder={shoulder} aria-label="Corrida de pontos">
			<div className="score-panel">
				<ComboLine store={store} />
				<Blocks kind="hits" total={LIGHT_HITS} left={score.lightHits}>
					<path d="M8 1v4M8 11v4M1 8h4M11 8h4M3 3l2.8 2.8M10.2 10.2 13 13M13 3l-2.8 2.8M5.8 10.2 3 13" />
				</Blocks>
				<div className="score-main">
					<div className="score-stats">
						<Stat label="Combo" store={store} read={readCombo} />
						<Stat label="Velocidade" store={store} read={readSpeed} />
						<Stat label="Tempo" store={store} read={readComboTime} />
						<strong className="score-total">
							<Live store={store} read={readTotal} />
						</strong>
					</div>
					<div className="score-bar">
						<RecordFill store={store} />
						<strong>
							<Live store={store} read={readPoints} /> PTS
						</strong>
					</div>
				</div>
				<Blocks kind="lives" total={LIVES} left={score.lives}>
					<path d="M8 14S1.5 10 1.5 5.4C1.5 3.3 3 2 4.8 2 6.2 2 7.4 2.8 8 4c.6-1.2 1.8-2 3.2-2 1.8 0 3.3 1.3 3.3 3.4C14.5 10 8 14 8 14Z" />
				</Blocks>
			</div>
			<Board store={store} score={score} />
			<div className="score-notes">
				{RUN_MODES[score.mode].time !== null && (
					<p className="score-clock">
						Restam <Live store={store} read={readTimeLeft} />
					</p>
				)}
				{shoulder !== "dentro" ? (
					<p className="score-warning">
						{shoulder === "fora" ? "Volte para as faixas" : "Pontuação parada: fique nas faixas"}
					</p>
				) : (
					lastPass && (
						<p key={score.passes} className="score-pass" data-kind={lastPass}>
							{PASS_NAMES[lastPass]} <b>+{formatPoints(score.lastPassPoints)}</b>
						</p>
					)
				)}
			</div>
		</section>
	);
}

/** As melhores corridas do modo na classe do carro, com a atual no lugar em que está */
function Board({ store, score }: { store: HudStore; score: ScoreView }) {
	const { bestRuns, carIndex } = store.getState();
	const rows: (RunRecord | null)[] = [...bestRuns[score.mode]];
	rows.splice(score.rank, 0, null);
	return (
		<div className="score-board">
			<h2>
				Melhores na classe <ClassBadge index={carIndex} />
			</h2>
			<ol>
				{rows.slice(0, BOARD_ROWS).map((run, i) => (
					<li key={i} data-now={run === null}>
						<span>#{i + 1}</span>
						<span>{run ? (VEHICLE_DEFINITIONS[run.vehicleId]?.name ?? "—") : "Agora"}</span>
						<b>{run ? formatPoints(run.points) : <Live store={store} read={readPoints} />}</b>
					</li>
				))}
			</ol>
		</div>
	);
}

/** Resultado da corrida que acabou de terminar */
export function RunCard({ summary }: { summary: RunSummary }) {
	const { points, passes, bestCombo, credits, prize, record, end, index } = summary;
	return (
		<section className="score score--done" role="status">
			<div className="score-panel">
				<div className="score-main">
					<h2>
						{END_NAMES[end]}
						<ClassBadge index={index} missing="Sem classe" />
					</h2>
					<div className="score-bar">
						<strong>{formatPoints(points)} PTS</strong>
					</div>
					<div className="score-stats">
						<div className="score-stat">
							<span>{formatPoints(passes)}</span>
							<small>Passagens</small>
						</div>
						<div className="score-stat">
							<span>{formatMultiplier(bestCombo)}</span>
							<small>Melhor combo</small>
						</div>
						<div className="score-stat">
							<span>+{formatPoints(credits)}</span>
							<small>Créditos</small>
						</div>
					</div>
				</div>
			</div>
			{record && (
				<div className="score-notes">
					<p className="score-record">
						{prize > 0 ? `Estreia na classe: +${formatPoints(prize)} créditos` : "Novo recorde da classe"}
					</p>
				</div>
			)}
		</section>
	);
}
