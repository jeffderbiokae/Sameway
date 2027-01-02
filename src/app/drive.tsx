import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton, TextButton } from '@/components/buttons';
import { Field } from '@/components/field';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { SavedNote } from '@/components/saved-note';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import {
  cancelRide,
  getDriverStatus,
  listMyPlans,
  listMyRides,
  listMyVehicles,
  listRidersOnRides,
  sendDriverRequest,
  setPlanStatus,
  type MyPlan,
  type MyRide,
  type RiderOnRide,
} from '@/lib/driver';
import { dataErrorMessage } from '@/lib/errors';
import { formatPrice } from '@/lib/money';
import { formatDeparture, formatWeekdays } from '@/lib/time';
import { canStartTrip } from '@/lib/trip';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// The driver's screen: ask to drive, then add a car, post rides and see
// who booked them.
export default function DriveScreen() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';

  const status = useLoad(() => getDriverStatus(userId), [userId], {
    cacheKey: `driver-status:${userId}`,
  });
  const approved = status.data?.approved === true;
  const work = useLoad(
    async () => {
      if (!approved) return null;
      const [cars, rides, plans] = await Promise.all([
        listMyVehicles(userId),
        listMyRides(userId),
        listMyPlans(userId),
      ]);
      const riders = await listRidersOnRides(rides.map((r) => r.id));
      return { cars, rides, plans, riders };
    },
    [userId, approved],
    // Only approved drivers have anything to save.
    { cacheKey: approved ? `drive:${userId}` : undefined },
  );

  // Load again when coming back from "Add a car" or "Post a ride" (not on
  // the first visit, which already loads).
  const reloadWork = work.reload;
  const seenOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seenOnce.current) reloadWork();
      seenOnce.current = true;
    }, [reloadWork]),
  );

  if (status.loading && !status.data) return <Loading />;
  // With no connection but a saved copy, carry on with the saved copy.
  if (!status.data) {
    return (
      <Screen>
        <ErrorText>{dataErrorMessage(status.error)}</ErrorText>
        <PrimaryButton label="Try again" onPress={status.reload} />
      </Screen>
    );
  }

  if (!approved) {
    return <AskToDrive userId={userId} status={status.data} onSent={status.reload} />;
  }

  const data = work.data;
  return (
    <Screen>
      <Heading>Your driving</Heading>
      <SavedNote savedAt={work.savedAt} />
      {work.error ? <ErrorText>{dataErrorMessage(work.error)}</ErrorText> : null}
      {!data ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
      ) : data.cars.length === 0 ? (
        <>
          <Body>Add your car first. Riders see it only after they book a seat.</Body>
          <PrimaryButton label="Add a car" onPress={() => router.push('/add-car')} />
        </>
      ) : (
        <>
          <PrimaryButton label="Post a ride" onPress={() => router.push('/post-ride')} />
          <RegularRides plans={data.plans} onChanged={work.reload} />
          <ComingRides rides={data.rides} riders={data.riders} onChanged={work.reload} />
          <Subheading>Your cars</Subheading>
          {data.cars.map((car) => (
            <Card key={car.id}>
              <Body>{`${car.colour} ${car.make} ${car.model}`}</Body>
              <Muted>{`${car.plate} · ${car.passenger_seats} rider seats`}</Muted>
            </Card>
          ))}
          <TextButton label="Add another car" onPress={() => router.push('/add-car')} />
        </>
      )}
    </Screen>
  );
}

function Loading() {
  return (
    <Screen>
      <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Loading" />
    </Screen>
  );
}

function AskToDrive({
  userId,
  status,
  onSent,
}: {
  userId: string;
  status: { request: { status: string } | null };
  onSent: () => void;
}) {
  const [route, setRoute] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status.request?.status === 'pending') {
    return (
      <Screen>
        <Heading>Request sent</Heading>
        <Body>
          The SameWay team will call you to check your licence and car. Once you are approved, this
          screen lets you post rides.
        </Body>
      </Screen>
    );
  }
  if (status.request?.status === 'declined') {
    return (
      <Screen>
        <Heading>Not approved</Heading>
        <Body>The SameWay team could not approve you as a driver. You can still find rides.</Body>
      </Screen>
    );
  }

  async function handleSend() {
    if (route.trim().length < 2) {
      setError('Type where you usually drive, for example Madina to Circle.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await sendDriverRequest(userId, route);
      onSent();
    } catch (e) {
      setError(dataErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Drive with SameWay</Heading>
      <Body>
        Share the seats you already have on your daily trip, and riders share the cost. Every driver
        is checked by the SameWay team first.
      </Body>
      <Field
        label="Where do you usually drive?"
        value={route}
        onChangeText={setRoute}
        placeholder="Madina to Circle, weekdays"
        maxLength={200}
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Ask to drive" onPress={handleSend} busy={busy} />
    </Screen>
  );
}

function RegularRides({ plans, onChanged }: { plans: MyPlan[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  if (plans.length === 0) return null;

  async function change(plan: MyPlan, status: 'active' | 'paused' | 'ended') {
    setError(null);
    try {
      await setPlanStatus(plan.id, status);
      onChanged();
    } catch (e) {
      setError(dataErrorMessage(e));
    }
  }

  function confirmEnd(plan: MyPlan) {
    Alert.alert(
      'End this regular ride?',
      'Its coming rides are cancelled and every regular rider loses their seat. This cannot be undone.',
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'End it', style: 'destructive', onPress: () => change(plan, 'ended') },
      ],
    );
  }

  return (
    <>
      <Subheading>Regular rides</Subheading>
      <ErrorText>{error}</ErrorText>
      {plans.map((plan) => (
        <Card key={plan.id}>
          <Body>{`${plan.origin_name} to ${plan.destination_name}`}</Body>
          <Muted>
            {`${formatWeekdays(plan.weekdays)} at ${plan.departure_time.slice(0, 5)} · ${plan.seats_offered} seats · ${formatPrice(plan.price_per_seat_pesewas)} a seat`}
          </Muted>
          {plan.status === 'paused' ? (
            <>
              <Muted>Paused. Riders keep their place.</Muted>
              <TextButton label="Start again" onPress={() => change(plan, 'active')} />
            </>
          ) : (
            <TextButton label="Pause" onPress={() => change(plan, 'paused')} />
          )}
          <TextButton label="End this regular ride" onPress={() => confirmEnd(plan)} />
        </Card>
      ))}
    </>
  );
}

function ComingRides({
  rides,
  riders,
  onChanged,
}: {
  rides: MyRide[];
  riders: RiderOnRide[];
  onChanged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  function confirmCancel(ride: MyRide) {
    Alert.alert(
      'Cancel this ride?',
      ride.seats_booked > 0
        ? 'Riders with a seat lose it. Please only cancel if you really cannot go.'
        : 'Nobody has booked it yet.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Cancel ride',
          style: 'destructive',
          onPress: async () => {
            setError(null);
            try {
              await cancelRide(ride.id);
              onChanged();
            } catch (e) {
              setError(dataErrorMessage(e));
            }
          },
        },
      ],
    );
  }

  return (
    <>
      <Subheading>Coming rides</Subheading>
      <ErrorText>{error}</ErrorText>
      {rides.length === 0 ? <Muted>No rides in the next days.</Muted> : null}
      {rides.map((ride) => {
        const names = riders
          .filter((b) => b.ride_id === ride.id)
          .map((b) =>
            b.seats > 1 ? `${b.rider?.display_name} (${b.seats})` : b.rider?.display_name,
          )
          .join(', ');
        return (
          <Card key={ride.id}>
            <Body>{`${formatDeparture(ride.departs_at)}: ${ride.origin_name} to ${ride.destination_name}`}</Body>
            <Muted>{`${ride.seats_booked} of ${ride.seats_offered} seats booked${names ? `: ${names}` : ''}`}</Muted>
            {canStartTrip(ride.departs_at) && !ride.riders_picked_up_at ? (
              <PrimaryButton
                label={ride.trip_started_at ? 'Open the trip' : 'On my way'}
                onPress={() => router.push({ pathname: '/trip', params: { id: ride.id } })}
              />
            ) : null}
            <TextButton label="Cancel this ride" onPress={() => confirmCancel(ride)} />
          </Card>
        );
      })}
    </>
  );
}
