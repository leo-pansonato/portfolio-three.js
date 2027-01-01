import { ReactNode, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import { CRUISE_PAY } from "../../../game/economy/CruisePay";
import { buyCar, carCost, ownsCar, resaleOf, sellCar } from "../../../game/economy/dealership";
import { buildOf, carOf, Progress } from "../../../game/progress/progress";
import type ProgressStore from "../../../persistence/ProgressStore";
import type { UnitSettings } from "../../../settings/units";
import { ConfirmButton, SkewButton } from "../controls";
import { focusNext } from "../focusNavigation";
import CarClass from "../garage/CarClass";
import { ClassSummary, Figures } from "../garage/Figures";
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

/** Escolher um carro, compará-lo, comprar ou vender; peças e ajustes ficam na tunagem, com o carro à vista */
export default function GarageTab({ vehicleId, viewedId, onView, units, progress: store, actions }: GarageTabProps) {
	const { progress, status } = useSyncExternalStore(store.subscribe, store.getState);
	const car = carOf(progress, viewedId);
	const owned = ownsCar(progress, viewedId);
	const inUse = viewedId === vehicleId;
	// um carro de outro dono é comparado com o que está em uso
	const now = useFigures(actions, { vehicleId, ...buildOf(carOf(progress, vehicleId)) });
	const viewed = useFigures(actions, { vehicleId: viewedId, ...buildOf(car) });

	const trade = (change: (progress: Progress) => Progress) =>
		void actions.trade(change).then((done) => {
			if (done) focusNext();
		});
	const drive = () => actions.selectVehicle(viewedId);
	const carPrice = carCost(progress, viewedId);

	let offer: ReactNode;
	if (owned) {
		const resale = resaleOf(progress, viewedId);
		offer = (
			<>
				<SkewButton
					className="menu-buy"
					shortcut="action"
					next={inUse}
					onClick={() => actions.tuneCar(viewedId)}
				>
					Melhorias e ajustes
				</SkewButton>
				{!inUse && (
					<SkewButton next onClick={drive}>
						Dirigir este carro
					</SkewButton>
				)}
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
				<Figures
					now={owned ? viewed : now}
					next={owned ? undefined : viewed}
					units={units}
					names={(owned ? [viewedId] : [vehicleId, viewedId]).map((id) => VEHICLE_DEFINITIONS[id].name)}
				/>
			</div>
			<aside className="menu-aside menu-tests">
				<h3>{price(progress.credits)} créditos</h3>
				<ClassSummary now={viewed} />
				{offer}
				{status === "falhou" && <p role="status">Não foi possível salvar. Tente novamente.</p>}
			</aside>
		</div>
	);
}

interface PurchaseProps {
	cost: number;
	credits: number;
	onBuy(): void;
}

/** Botão de compra ou, sem créditos, quanto falta e como ganhar */
function Purchase({ cost, credits, onBuy }: PurchaseProps) {
	if (cost > credits) {
		return (
			<p role="status">
				Faltam {price(cost - credits)} créditos. Dirigir nas estradas rende
				{` ${CRUISE_PAY}`} por minuto; corridas de pontos pagam mais.
			</p>
		);
	}
	return (
		<SkewButton className="menu-buy" shortcut="action" onClick={onBuy}>
			{`Comprar por ${price(cost)}`}
		</SkewButton>
	);
}
