import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TextButton } from '@/components/buttons';
import { Field } from '@/components/field';
import { searchPlaces, type Place } from '@/lib/places';
import { colors, fontSizes, spacing, touchTarget } from '@/theme';

// Pick a place by typing part of its name. No map, so it works on a slow
// connection and uses no data at all.

type Props = {
  label: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  /** A place that cannot be picked (the other end of the trip). */
  exclude?: Place | null;
};

const SHOWN = 6;

export function PlacePicker({ label, value, onChange, exclude }: Props) {
  const [query, setQuery] = useState('');

  if (value) {
    return (
      <View style={styles.group}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.chosen}>
          <Text style={styles.chosenName}>{value.name}</Text>
          <TextButton label="Change" onPress={() => onChange(null)} />
        </View>
      </View>
    );
  }

  const matches = searchPlaces(query).filter((p) => p.id !== exclude?.id);
  return (
    <View style={styles.group}>
      <Field
        label={label}
        value={query}
        onChangeText={setQuery}
        placeholder="Type a place, for example Madina"
        autoCorrect={false}
      />
      {matches.slice(0, SHOWN).map((place) => (
        <Pressable
          key={place.id}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${place.name}`}
          onPress={() => {
            onChange(place);
            setQuery('');
          }}
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
        >
          <Text style={styles.optionName}>{place.name}</Text>
          {place.aliases?.length ? (
            <Text style={styles.optionAlias}>{place.aliases.join(', ')}</Text>
          ) : null}
        </Pressable>
      ))}
      {matches.length === 0 ? (
        <Text style={styles.optionAlias}>
          No place with that name yet. Try a nearby junction or market.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.small },
  label: { fontSize: fontSizes.body, fontWeight: 'bold', color: colors.text },
  chosen: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 8,
    paddingLeft: 12,
    paddingRight: 4,
  },
  chosenName: { fontSize: fontSizes.large, color: colors.text, fontWeight: 'bold' },
  option: {
    minHeight: touchTarget,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing.small,
  },
  optionName: { fontSize: fontSizes.body, color: colors.text },
  optionAlias: { fontSize: fontSizes.body, color: colors.mutedText },
  pressed: { opacity: 0.7 },
});
