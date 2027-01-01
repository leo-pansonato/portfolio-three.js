import { ReactNode, useState, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import { sameBuild, VehicleBuild } from "../../../data/vehicles/build";
import { CRUISE_PAY } from "../../../game/economy/CruisePay";
import { buyCar, carCost, ownsCar, resaleOf, sellCar } from "../../../game/economy/dealership";
import { buildCar, costOf, selectSetup } from "../../../game/economy/workshop";
import { buildOf, carOf, Progress } from "../../../game/progress/progress";
import type ProgressStore from "../../../persistence/ProgressStore";
import type { UnitSettings } from "../../../settings/units";
import { ConfirmButton, SkewButton } from "../controls";
import { focusContinue } from "../focusNavigation";
import CarClass from "../garage/CarClass";
import { ClassSummary, Figures } from "../garage/Figures";
import PartsList from "../garage/PartsList";
import TuningList from "../garage/TuningList";
import { carNote, price } from "../garage/labels";
import { useFigures } from "../garage/useFigures";
import type { MenuActions } from "../mountMenu";

interface GarageTabProps {
	/** Carro em uso */
	vehicleId: string;
	/** Carro aberto na garagem */
	viewedId: string;
	onView(vehicleId: string): void;
	units: UnitSettings;
	progress: ProgressStore;
	actions: MenuActions;
}

/** Escolher um carro, compará-lo, comprar ou vender, e montar os que já são do jogador */
export default function GarageTab({ vehicleId, viewedId, onView, units, progress: store, actions }: GarageTabProps) {
	const { progress, status } = useSyncExternalStore(store.subscribe, store.getState);
	const car = carOf(progress, viewedId);
	const owned = ownsCar(progress, viewedId);
	const inUse = viewedId === vehicleId;
	const [section, setSection] = useState<"parts" | "tuning">("parts");
	/** Peças e ajustes escolhidos e ainda não aplicados, e em que carro */
	const [plan, setPlan] = useState<{ vehicleId: string; build: VehicleBuild } | null>(null);
	const current = buildOf(car);
	const build = plan?.vehicleId === viewedId ? plan.build : current;
	const changed = !sameBuild(build, current);
	const choose = (change: Partial<VehicleBuild>) => setPlan({ vehicleId: viewedId, build: { ...build, ...change } });
	// um carro de outro dono é comparado com o que está em uso; um do jogador, com ele mesmo antes da mudança
	const before = owned ? viewedId : vehicleId;
	const now = useFigures(actions, { vehicleId: before, ...buildOf(carOf(progress, before)) });
	const planned = useFigures(actions, { vehicleId: viewedId, ...build });
	const next = changed || before !== viewedId ? planned : undefined;

	const trade = (change: (progress: Progress) => Progress) =>
		void actions.trade(change).then((done) => {
			if (!done) return;
			focusContinue();
			setPlan(null);
		});
	const drive = () => actions.selectVehicle(viewedId);
	const carPrice = carCost(progress, viewedId);

	let offer: ReactNode;
	if (changed) {
		offer = (
			<>
				<Purchase
					cost={costOf(car, build.parts)}
					credits={progress.credits}
					free="Aplicar"
					onBuy={() => trade((now) => buildCar(now, viewedId, build))}
				/>
				<SkewButton
					onClick={() => {
						focusContinue();
						setPlan(null);
					}}
				>
					Desfazer
				</SkewButton>
			</>
		);
	} else if (owned) {
		const resale = resaleOf(progress, viewedId);
		offer = !inUse && (
			<>
				<SkewButton className="menu-buy" onClick={drive}>
					Dirigir este carro
				</SkewButton>
				{resale !== null && (
					<ConfirmButton
						confirm="Confirmar venda"
						onClick={() => trade((now) => sellCar(now, viewedId))}
					>{`Vender por ${price(resale)}`}</ConfirmButton>
				)}
			</>
		);
	} else if (progress.garage.length === 0) {
		offer = (
			<>
				<p>O primeiro carro é grátis, e é seu para sempre. Dirija todos antes de escolher.</p>
				<ConfirmButton
					className="menu-buy"
					confirm="Confirmar escolha"
					onClick={() => trade((now) => buyCar(now, viewedId, carPrice))}
				>
					Ficar com este carro
				</ConfirmButton>
				{!inUse && <SkewButton onClick={drive}>Experimentar</SkewButton>}
			</>
		);
	} else {
		offer = (
			<Purchase
				cost={carPrice}
				credits={progress.credits}
				onBuy={() => trade((now) => buyCar(now, viewedId, carPrice))}
			/>
		);
	}

	return (
		<div className="menu-columns">
			<div>
				<div className="menu-presets menu-presets--slim" role="group" aria-label="Carros">
					{Object.entries(VEHICLE_DEFINITIONS).map(([id, { name }]) => (
						<SkewButton
							key={id}
							className="menu-preset"
							pressed={id === viewedId}
							onClick={() => onView(id)}
						>
							{name}
							<small>{carNote(progress, id, vehicleId)}</small>
							<CarClass actions={actions} vehicleId={id} {...buildOf(carOf(progress, id))} />
						</SkewButton>
					))}
				</div>
				{owned ? (
					<>
						<div className="menu-sections" role="group" aria-label="O que mudar no carro">
							<SkewButton pressed={section === "parts"} onClick={() => setSection("parts")}>
								Peças
							</SkewButton>
							<SkewButton pressed={section === "tuning"} onClick={() => setSection("tuning")}>
								Ajustes
							</SkewButton>
						</div>
						{section === "parts" ? (
							<PartsList car={car} parts={build.parts} onChange={(parts) => choose({ parts })} />
						) : (
							<TuningList
								car={car}
								vehicle={VEHICLE_DEFINITIONS[viewedId]}
								tuning={build.tuning}
								onChange={(tuning) => choose({ tuning })}
								onSelect={(setup) => {
									setPlan(null);
									void actions.trade((now) => selectSetup(now, viewedId, setup));
								}}
							/>
						)}
					</>
				) : (
					<Figures
						now={now}
						next={next}
						units={units}
						names={[before, viewedId].map((id) => VEHICLE_DEFINITIONS[id].name)}
					/>
				)}
			</div>
			<aside className="menu-aside menu-tests">
				<h3>{price(progress.credits)} créditos</h3>
				<ClassSummary now={owned ? now : planned} next={owned ? next : undefined} />
				{owned && <Figures now={now} next={next} units={units} />}
				{offer}
				{status === "falhou" && <p role="status">Não foi possível salvar. Tente novamente.</p>}
			</aside>
		</div>
	);
}

interface PurchaseProps {
	cost: number;
	credits: number;
	/** Nome da ação quando não há o que pagar */
	free?: string;
	onBuy(): void;
}

/** Botão de compra ou, sem créditos, quanto falta e como ganhar */
function Purchase({ cost, credits, free, onBuy }: PurchaseProps) {
	if (cost > credits) {
		return (
			<p role="status">
				Faltam {price(cost - credits)} créditos. Dirigir nas estradas rende
				{` ${CRUISE_PAY}`} por minuto; corridas de pontos pagam mais.
			</p>
		);
	}
	return (
		<SkewButton className="menu-buy" onClick={onBuy}>
			{cost === 0 && free ? free : `Comprar por ${price(cost)}`}
		</SkewButton>
	);
}
