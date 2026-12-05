export function HealthPage({ status }: { status: string }) {
	return (
		<main>
			<h1>atelier</h1>
			<p>API : {status}</p>
		</main>
	);
}
