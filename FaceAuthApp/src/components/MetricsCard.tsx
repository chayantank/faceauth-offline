import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';

/** Props for the MetricsCard component. */
export interface MetricsCardProps {
  /** Card title (e.g. "Enrolled Users"). */
  title: string;
  /** Primary value to display (numeric or string). */
  value: string | number;
  /** Optional smaller text below the value. */
  subtitle?: string;
  /** Colour of the value. */
  color: string;
}

/** One figure with a title. Fades in, and counts up if the value is a number. */
export const MetricsCard: React.FC<MetricsCardProps> = ({
  title,
  value,
  subtitle,
  color,
}) => {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;
  const counterAnim = useRef(new Animated.Value(0)).current;
  const [displayValue, setDisplayValue] = React.useState<string>(
    typeof value === 'number' ? '0' : String(value),
  );

  useEffect(() => {
    // Entrance animation
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 500,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 500,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  useEffect(() => {
    if (typeof value === 'number') {
      counterAnim.setValue(0);
      const listener = counterAnim.addListener(({ value: v }) => {
        setDisplayValue(Math.round(v).toString());
      });

      Animated.timing(counterAnim, {
        toValue: value,
        duration: 800,
        useNativeDriver: false,
      }).start();

      return () => counterAnim.removeListener(listener);
    } else {
      setDisplayValue(String(value));
    }
  }, [value, counterAnim]);

  return (
    <Animated.View
      style={[
        styles.card,
        {
          opacity: fadeAnim,
          transform: [{ translateY: slideAnim }],
        },
      ]}
    >
      <Text style={styles.title}>{title}</Text>
      <Text style={[styles.value, { color }]}>{displayValue}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 16,
    padding: 16,
    margin: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  title: {
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.5)',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  value: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.4)',
    marginTop: 2,
  },
});
