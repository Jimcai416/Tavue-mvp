import Paper from "../components/Paper";
import MuffinPage from "../components/MuffinPage";
import type { Session } from "@supabase/supabase-js";
import { currentAccountSession, watchAccountSession } from "../lib/accountAuth";
import { listSubmittedPhotos, photoRewardsEnabled, submitDishPhoto, withdrawDishPhoto, type SubmittedPhoto } from "../lib/photoRewards";
import AccountSignInSheet from "../components/AccountSignInSheet";
import { NativeStatusTop } from "../components/nativeStatusInsets";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Image,
  Modal, PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { ScreenStack, ScreenStackItem } from "react-native-screens";
import { TAB_BAR_CONTENT_INSET } from "../components/BottomTabBar";
import { useAdaptiveLayout } from "../components/AdaptiveLayout";
import NativeTabContent from "../components/NativeTabContent";
import GlassSurface, { EdgeGlass, scrollGlassOpacity } from "../components/GlassSurface";
import { track } from "../lib/analytics";
import {
  contributionCount,
  deleteOrders,
  getOrders,
  MAX_REWARDED_PHOTOS_PER_ORDER,
  removeContribution,
  saveContribution,
  type SavedOrder,
  type SavedOrderLine,
  updateRestaurant,
} from "../lib/orders";
import {
  deleteContributionPhoto,
  persistContributionPhoto,
  resolveContributionPhotoUri,
} from "../lib/contributionPhotos";
import { useT } from "../lib/i18n";
import { useTabBarMinimizeOnScroll } from "../lib/tabBarScroll";
import { canSwipeHistoryRow, historyRowPosition, historyRowSnap } from "../lib/orderHistorySwipe";
import { useReducedMotion } from "../lib/useReducedMotion";
import { fonts, radius, rootTabTitle, shadow, space, type ThemeColors } from "../theme";
import { useThemeStyles, useColors } from "../appearance";

const HEADER_HEIGHT = 68;
const SWIPE_ACTION_WIDTH = 88;

export function ordersByDate(orders: SavedOrder[]): SavedOrder[] {
  return [...orders].sort((left, right) => {
    const time = (iso: string) => Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : -Infinity;
    return time(right.createdAt) - time(left.createdAt) || 0;
  });
}

export function orderDayKey(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? [date.getFullYear(), date.getMonth(), date.getDate()].join("-")
    : "";
}

function orderSummary(order: SavedOrder, items: string): string {
  const count = itemCount(order);
  const firstDish = order.lines[0]?.dish;
  return [String(count) + " " + (items === "items" && count === 1 ? "item" : items),
    firstDish?.translated_name?.trim() || firstDish?.original_name?.trim()].filter(Boolean).join(" · ");
}

function orderTitle(order: SavedOrder, fallback: string): string {
  return order.restaurant?.name || order.cuisine || fallback;
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function itemCount(order: SavedOrder): number {
  return order.lines.reduce((total, line) => total + line.qty, 0);
}

function ContributionImage({ uri, thumbnail = false }: { uri: string; thumbnail?: boolean }) {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const [resolvedUri, setResolvedUri] = useState<string | null>(
    Platform.OS === "web" ? null : uri
  );

  useEffect(() => {
    let active = true;
    void resolveContributionPhotoUri(uri)
      .then((next) => {
        if (active) setResolvedUri(next);
      })
      .catch(() => {
        if (active) setResolvedUri(null);
      });
    return () => {
      active = false;
    };
  }, [uri]);

  const imageStyle = thumbnail ? styles.historyPhoto : styles.contributionImage;
  if (!resolvedUri) {
    return (
      <View style={[imageStyle, styles.contributionImageLoading]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  return <Image source={{ uri: resolvedUri }} style={imageStyle} />;
}

function confirmOrderDeletion({
  title,
  body,
  cancelLabel,
  deleteLabel,
}: {
  title: string;
  body: string;
  cancelLabel: string;
  deleteLabel: string;
}): Promise<boolean> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return Promise.resolve(window.confirm(`${title}\n\n${body}`));
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (answer: boolean) => {
      if (settled) return;
      settled = true;
      resolve(answer);
    };
    Alert.alert(
      title,
      body,
      [
        { text: cancelLabel, style: "cancel", onPress: () => finish(false) },
        { text: deleteLabel, style: "destructive", onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) }
    );
  });
}

function SwipeableOrderRow({
  children,
  deleteLabel,
  editMode,
  selected,
  compact = false,
  reduceMotion = false,
  onDelete,
  onOpen,
  onToggle,
}: React.PropsWithChildren<{
  deleteLabel: string;
  editMode: boolean;
  selected: boolean;
  compact?: boolean;
  reduceMotion?: boolean;
  onDelete: () => void;
  onOpen: () => void;
  onToggle: () => void;
}>) {
  const styles = useThemeStyles(createStyles);
  const translateX = useRef(new Animated.Value(0)).current;
  const currentX = useRef(0);
  const drag = useRef<{ start: number; dx: number } | null>(null);
  const [open, setOpen] = useState(false);
  const latest = useRef({ editMode, reduceMotion, onDelete, onOpen, onToggle });
  latest.current = { editMode, reduceMotion, onDelete, onOpen, onToggle };

  useEffect(() => {
    const listener = translateX.addListener(({ value }) => { currentX.current = value; });
    return () => translateX.removeListener(listener);
  }, [translateX]);

  const settle = useCallback((toValue: number) => {
    drag.current = null;
    translateX.stopAnimation();
    setOpen(toValue < 0);
    if (latest.current.reduceMotion) {
      currentX.current = toValue;
      translateX.setValue(toValue);
      return;
    }
    Animated.spring(translateX, {
      toValue,
      damping: 24,
      stiffness: 290,
      mass: 0.8,
      overshootClamping: true,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [translateX]);

  useEffect(() => {
    if (editMode) settle(0);
  }, [editMode, settle]);

  const panResponder = useMemo(() => {
    const shouldClaim: Parameters<typeof PanResponder.create>[0]["onMoveShouldSetPanResponder"] =
      (_, gesture) => !latest.current.editMode && canSwipeHistoryRow(currentX.current, gesture);
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: shouldClaim,
      onMoveShouldSetPanResponder: shouldClaim,
      onPanResponderGrant: (_, gesture) => {
        const session = { start: currentX.current, dx: gesture.dx };
        drag.current = session;
        // Grab the animated position, not the last target. A second touch
        // can instantly reverse a row that is already settling.
        translateX.stopAnimation(value => {
          if (drag.current !== session) return;
          session.start = value;
          translateX.setValue(historyRowPosition(value, session.dx, SWIPE_ACTION_WIDTH));
        });
      },
      onPanResponderMove: (_, gesture) => {
        if (!drag.current || gesture.numberActiveTouches !== 1) return;
        drag.current.dx = gesture.dx;
        translateX.setValue(historyRowPosition(drag.current.start, gesture.dx, SWIPE_ACTION_WIDTH));
      },
      onPanResponderRelease: (_, gesture) => {
        if (drag.current) settle(historyRowSnap(drag.current.start, gesture, SWIPE_ACTION_WIDTH));
      },
      onPanResponderTerminationRequest: () => true,
      onPanResponderTerminate: () => settle(0),
    });
  }, [translateX, settle]);

  const handlePress = () => {
    if (latest.current.editMode) {
      latest.current.onToggle();
    } else if (currentX.current < -2) {
      settle(0);
    } else {
      latest.current.onOpen();
    }
  };

  return (
    <View style={compact ? styles.compactSwipeShadow : styles.swipeShadow}>
      <View style={[styles.swipeShell, compact && styles.compactSwipeShell]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? "yes" : "no-hide-descendants"}
          style={styles.swipeDelete}
          onPress={() => latest.current.onDelete()}
        >
          <Text style={styles.swipeDeleteText}>{deleteLabel}</Text>
        </Pressable>
        <Animated.View
          {...panResponder.panHandlers}
          style={{ transform: [{ translateX }] }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityActions={[{ name: "activate" }, { name: "delete", label: deleteLabel }]}
            accessibilityState={{ selected: editMode ? selected : undefined }}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "delete") latest.current.onDelete();
              if (event.nativeEvent.actionName === "activate") handlePress();
            }}
            style={({ pressed }) => [styles.orderCard, compact && styles.compactOrderCard, pressed && styles.cardPressed]}
            onPress={handlePress}
          >
            {editMode && (
              <View style={[styles.selectionCircle, selected && styles.selectionCircleSelected]}>
                {selected && <Text style={styles.selectionCheck}>✓</Text>}
              </View>
            )}
            <View style={styles.orderCardBody}>{children}</View>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

export default function OrderHistoryScreen({
  onBack,
  onDetailChange,
  onTabBarCompactChange,
}: {
  onBack: () => void;
  onDetailChange?: (open: boolean) => void;
  onTabBarCompactChange?: (compact: boolean) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { bottomNavOverlay } = useAdaptiveLayout();
  const [orders, setOrders] = useState<SavedOrder[]>([]);
  const compactHistory = Platform.OS === "ios";
  const systemTop = React.useContext(NativeStatusTop);
  const displayOrders = useMemo(() => compactHistory ? ordersByDate(orders) : orders, [orders, compactHistory]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [showSignIn, setShowSignIn] = useState(false);
  const [receipt, setReceipt] = useState<{order: string; uri: string; dish: string} | null>(null);
  useEffect(() => { setReceipt(null); }, [selectedId, session?.user.id]);
  const [photoRevision, setPhotoRevision] = useState(0);
  const [remote, setRemote] = useState<{ order: string; user: string; photos: SubmittedPhoto[] }>();
  const [loading, setLoading] = useState(true);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [restaurantDraft, setRestaurantDraft] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const handleTabBarScroll = useTabBarMinimizeOnScroll(onTabBarCompactChange);
  const reduceMotion = useReducedMotion();
  const scrollY = useRef(new Animated.Value(0)).current;
  const headerOpacity = scrollGlassOpacity(scrollY);
  const handleHistoryScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: compactHistory, listener: handleTabBarScroll },
  ), [compactHistory, handleTabBarScroll, scrollY]);

  useEffect(() => {
    void getOrders().then((next) => {
      setOrders(next);
      setLoading(false);
    });
    void track("order_history_opened", { source: "history" });
  }, []);

  const selected = useMemo(
    () => orders.find((order) => order.id === selectedId) ?? null,
    [orders, selectedId]
  );

  useEffect(() => {
    if (!photoRewardsEnabled) return;
    let active = true, hadEvent = false;
    const stop = watchAccountSession(next => { hadEvent = true; if (active) setSession(next); });
    void currentAccountSession().then(next => { if (active && !hadEvent) setSession(next); }).catch(() => {});
    return () => { active = false; stop(); };
  }, []);
  useEffect(() => {
    if (!photoRewardsEnabled || !selectedId || !session) return;
    let active = true;
    const reload = () => void listSubmittedPhotos(session.access_token, selectedId).then(photos => {
      if (active) setRemote({ order: selectedId, user: session.user.id, photos });
    }).catch(() => {});
    reload();
    const timer = setInterval(reload, 20_000);
    return () => { active = false; clearInterval(timer); };
  }, [selectedId, session, photoRevision]);
  const currentPhotos = remote && remote.order === selectedId && remote.user === session?.user.id ? remote.photos : [];

  useEffect(() => {
    onDetailChange?.(Boolean(selectedId) || editMode);
  }, [editMode, onDetailChange, selectedId]);

  useEffect(() => () => onDetailChange?.(false), [onDetailChange]);

  useEffect(() => {
    setRestaurantDraft(selected?.restaurant?.name ?? "");
  }, [selected?.id, selected?.restaurant?.name]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selectedId) {
        setSelectedId(null);
      } else {
        onBack();
      }
      return true;
    });
    return () => subscription.remove();
  }, [onBack, selectedId]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        tavueScreen?: string;
        tavueOrderId?: string;
      } | null;
      if (state?.tavueScreen === "orderHistory") {
        setSelectedId(state.tavueOrderId ?? null);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function replaceOrder(next: SavedOrder) {
    setOrders((current) => current.map((order) => (order.id === next.id ? next : order)));
  }

  const closeEditMode = () => {
    setEditMode(false);
    setSelectedOrderIds(new Set());
  };

  const toggleEditMode = () => {
    if (editMode) {
      closeEditMode();
    } else {
      setEditMode(true);
    }
  };

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((current) => {
      const next = new Set(current);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  async function removeOrders(orderIds: string[]) {
    if (orderIds.length === 0 || deleting) return;
    const confirmed = await confirmOrderDeletion({
      title: t("deleteHistoryTitle"),
      body: t("deleteHistoryBody"),
      cancelLabel: t("deleteHistoryCancel"),
      deleteLabel: t("deleteHistoryConfirm"),
    });
    if (!confirmed) return;

    setDeleting(true);
    try {
      const removed = await deleteOrders(orderIds);
      await Promise.all(
        removed.flatMap((order) =>
          order.lines.flatMap((line) =>
            line.contribution?.localUri
              ? [deleteContributionPhoto(line.contribution.localUri)]
              : []
          )
        )
      );
      const removedIds = new Set(removed.map((order) => order.id));
      setOrders((current) => current.filter((order) => !removedIds.has(order.id)));
      setSelectedOrderIds(new Set());
      setEditMode(false);
    } catch {
      Alert.alert(t("deleteHistoryFailedTitle"), t("deleteHistoryFailedBody"));
    } finally {
      setDeleting(false);
    }
  }

  async function saveRestaurantName() {
    if (!selected) return;
    const next = await updateRestaurant(selected.id, restaurantDraft);
    if (next) replaceOrder(next);
  }

  async function pickPhoto(line: SavedOrderLine, fromCamera: boolean) {
    if (!selected) return;
    if (
      !line.contribution &&
      contributionCount(selected) >= MAX_REWARDED_PHOTOS_PER_ORDER
    ) {
      Alert.alert(t("maxPhotosTitle"), t("maxPhotosBody"));
      return;
    }
    if (!selected.restaurant?.name?.trim() && !restaurantDraft.trim()) {
      Alert.alert(t("restaurantNeededTitle"), t("restaurantNeededBody"));
      return;
    }

    if (!selected.restaurant?.name?.trim() && restaurantDraft.trim()) {
      const updated = await updateRestaurant(selected.id, restaurantDraft);
      if (updated) replaceOrder(updated);
    }

    const permission =
      Platform.OS === "web"
        ? { granted: true }
        : fromCamera
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(t("permTitle"), fromCamera ? t("photoCameraPermission") : t("photoLibraryPermission"));
      return;
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.85,
      selectionLimit: 1,
    };
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return;

    setSavingLineId(line.id);
    try {
      const photoId = `dish-${selected.id}-${line.id}-${Date.now().toString(36)}`;
      const localUri = await persistContributionPhoto(asset, photoId);
      const next = await saveContribution(selected.id, line.id, localUri);
      if (!next) throw new Error("contribution_not_saved");
      if (line.contribution?.localUri) {
        await deleteContributionPhoto(line.contribution.localUri);
      }
      replaceOrder(next);
      void track("dish_photo_saved", {
        source: fromCamera ? "camera" : "library",
        dishCount: 1,
      });
    } catch {
      Alert.alert(t("photoSaveFailedTitle"), t("photoSaveFailedBody"));
    } finally {
      setSavingLineId(null);
    }
  }

  async function removePhoto(line: SavedOrderLine) {
    if (!selected || !line.contribution) return;
    const next = await removeContribution(selected.id, line.id);
    await deleteContributionPhoto(line.contribution.localUri);
    if (next) replaceOrder(next);
  }

  async function sendPhoto(line: SavedOrderLine) {
    if (!selected || !line.contribution || savingLineId) return;
    const initial = await currentAccountSession().catch(() => null);
    if (!initial) { setShowSignIn(true); return; }
    const restaurant = selected.restaurant?.name ?? "";
    const photo = line.contribution;
    if (!restaurant) { Alert.alert(t("restaurantNeededTitle"), t("restaurantNeededBody")); return; }
    Alert.alert(t("photoSubmit"), t("photoConsent"), [
      { text: t("photoCancel"), style: "cancel" },
      { text: t("photoSubmit"), onPress: () => { void (async () => {
        setSavingLineId(line.id);
        try {
          const verified = await currentAccountSession();
          if (!verified || verified.user.id !== initial.user.id) { setShowSignIn(true); return; }
          const response = await submitDishPhoto(verified.access_token, {
            orderRef: selected.id, lineRef: line.id, dish: line.dish.original_name || line.dish.translated_name || "",
            restaurant, localUri: photo.localUri,
          });
          if (response.withdrawn) throw Error("photo_already_submitted_or_limit");
          setRemote(prev => ({ order: selected.id, user: verified.user.id, photos: [response,
            ...(prev?.order === selected.id && prev.user === verified.user.id ? prev.photos.filter(p => p.lineRef !== line.id) : [])] }));
          if (response.status === "pending") setReceipt({order: selected.id, uri: photo.localUri, dish: line.dish.original_name});
          setPhotoRevision(n => n + 1);
        } catch (e) {
          Alert.alert(t("photoSendFailed"), t(e instanceof Error && e.message === "photo_already_submitted_or_limit" ? "photoDuplicateOrLimit" : "photoTryAgain"));
        } finally { setSavingLineId(null); }
      })(); } },
    ]);
  }

  function withdrawPhoto(item: SubmittedPhoto) {
    if (!session || savingLineId) return;
    Alert.alert(t("photoWithdraw"), t("photoWithdrawBody"), [
      { text: t("photoCancel"), style: "cancel" },
      { text: t("photoWithdraw"), style: "destructive", onPress: () => { void (async () => {
        setSavingLineId(item.lineRef);
        try {
          await withdrawDishPhoto(session.access_token, item.id);
          setRemote(prev => prev?.user === session.user.id ? { ...prev, photos: prev.photos.filter(p => p.id !== item.id) } : prev);
          setPhotoRevision(n => n + 1);
        } catch { Alert.alert(t("photoWithdraw"), t("photoTryAgain")); }
        finally { setSavingLineId(null); }
      })(); } },
    ]);
  }

  const goBack = () => {
    if (selectedId) {
      if (
        Platform.OS === "web" &&
        typeof window !== "undefined" &&
        (window.history.state as { tavueOrderId?: string } | null)?.tavueOrderId
      ) {
        window.history.back();
        return;
      }
      setSelectedId(null);
      return;
    }
    onBack();
  };

  const openOrder = (orderId: string) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.pushState(
        { tavueScreen: "orderHistory", tavueOrderId: orderId },
        "",
        window.location.href,
      );
    }
    setSelectedId(orderId);
  };

  const renderOrderDetail = (order: SavedOrder, insets: EdgeInsets, nativeBack = false) => (
    <>
    {receipt?.order === order.id && <Modal visible onRequestClose={() => setReceipt(null)}>
      <MuffinPage art="camera" photo={receipt.uri} title={t("photoInReview")} body={receipt.dish}
        primary={[t("done"), () => setReceipt(null)]} />
    </Modal>}
    <AccountSignInSheet visible={showSignIn} onClose={() => setShowSignIn(false)} />
    <OrderDetail
      order={order}
      insetsTop={nativeBack ? 0 : insets.top}
      insetsBottom={insets.bottom}
      nativeTitle={nativeBack ? orderTitle(order, t("menuFallback")) : undefined}
      restaurantDraft={restaurantDraft}
      setRestaurantDraft={setRestaurantDraft}
      saveRestaurantName={saveRestaurantName}
      savingLineId={savingLineId}
      pickPhoto={pickPhoto}
      removePhoto={removePhoto}
      remotePhotos={currentPhotos}
      sendPhoto={sendPhoto}
      withdrawPhoto={withdrawPhoto}
      signedIn={!!session}
    />
    </>
  );

  const renderHistory = (showLegacyDetail: SavedOrder | null, insets: EdgeInsets, bottomNavOverlay: boolean) => {
    const historyTop = compactHistory ? Math.min(insets.top, systemTop ?? insets.top) : insets.top;
    return (
    <View style={styles.container}>
      <Paper />
      <Animated.View pointerEvents="none"
        style={[styles.headerMaterial, { height: historyTop + HEADER_HEIGHT, opacity: compactHistory ? headerOpacity : 1 }]}>
        <EdgeGlass style={StyleSheet.absoluteFill} feathered={compactHistory} />
      </Animated.View>
      <View
        style={[
          styles.header,
          { height: historyTop + HEADER_HEIGHT, paddingTop: historyTop + space(2) },
        ]}
      >
        {showLegacyDetail ? (
          <GlassSurface style={styles.backGlass} intensity={50}>
            <Pressable style={styles.backButton} onPress={goBack} hitSlop={10}>
              <Text style={styles.backArrow}>‹</Text>
            </Pressable>
          </GlassSurface>
        ) : null}
        <View style={[styles.headerCopy, !showLegacyDetail && styles.headerCopyRoot]}>
          {(!compactHistory || showLegacyDetail) && <Text style={styles.eyebrow}>TAVUE · FOOD MEMORY</Text>}
          <Text style={showLegacyDetail ? styles.title : styles.rootTitle} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
            {showLegacyDetail ? orderTitle(showLegacyDetail, t("menuFallback")) : t("orderHistoryTitle")}
          </Text>
        </View>
        {!showLegacyDetail && orders.length > 0 && (
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.editButton, pressed && styles.editButtonPressed]}
            onPress={toggleEditMode}
          >
            <Text style={styles.editButtonText}>
              {editMode ? t("historyDone") : t("historyEdit")}
            </Text>
          </Pressable>
        )}
      </View>

      {showLegacyDetail ? renderOrderDetail(showLegacyDetail, insets) : (
        <Animated.FlatList<SavedOrder>
          data={displayOrders}
          extraData={{ editMode, selectedOrderIds }}
          keyExtractor={(order) => order.id}
          showsVerticalScrollIndicator={false}
          onScroll={compactHistory ? handleHistoryScroll : handleTabBarScroll}
          scrollEventThrottle={16}
          contentContainerStyle={[
            styles.listContent,
            compactHistory && styles.compactList,
            {
              paddingTop: historyTop + HEADER_HEIGHT + (compactHistory ? space(2) : space(5)),
              paddingBottom: insets.bottom + (bottomNavOverlay ? TAB_BAR_CONTENT_INSET : space(6)),
            },
          ]}
          {...{ [Platform.OS === "ios" ? "ListFooterComponent" : "ListHeaderComponent"]:
            <View style={styles.rewardIntro}>
              <Image accessible={false} source={require("../../assets/brand/muffin-camera.png")} style={{ width: 62, height: 62 }} />
              <View style={styles.rewardIntroCopy}>
                <Text style={styles.rewardTitle}>{t("photoRewardTitle")}</Text>
                <Text style={styles.rewardBody}>{t(photoRewardsEnabled ? "photoRewardLiveBody" : "photoRewardBody")}</Text>
              </View>
            </View>
          }}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator color={colors.accent} style={styles.loader} />
            ) : (
              <View style={styles.empty}>
                <Image accessible={false} source={require("../../assets/brand/muffin-sleep.png")} style={{ width: 164, height: 164 }} />
                <Text style={styles.emptyTitle}>{t("orderHistoryEmptyTitle")}</Text>
                <Text style={styles.emptyBody}>{t("orderHistoryEmptyBody")}</Text>
              </View>
            )
          }
          renderItem={({ item, index }) => {
            const photos = contributionCount(item);
            const cover = item.lines.find(line => line.contribution?.localUri)?.contribution?.localUri;
            const day = orderDayKey(item.createdAt);
            const dayLabel = compactHistory && day && (index === 0 || orderDayKey(displayOrders[index - 1].createdAt) !== day)
              ? formatOrderDate(item.createdAt) : null;
            const title = orderTitle(item, t("menuFallback"));
            const selectedForDeletion = selectedOrderIds.has(item.id);
            return (
              <View>
              {dayLabel ? <Text accessibilityRole="header" style={styles.historyDay}>{dayLabel}</Text> : null}
              <SwipeableOrderRow
                compact={compactHistory}
                reduceMotion={reduceMotion}
                deleteLabel={t("deleteHistoryConfirm")}
                editMode={editMode}
                selected={selectedForDeletion}
                onDelete={() => void removeOrders([item.id])}
                onOpen={() => openOrder(item.id)}
                onToggle={() => toggleOrderSelection(item.id)}
              >
                {compactHistory ? <View style={styles.compactRowContent}>
                  <View style={styles.historyBadge} accessibilityElementsHidden>
                    {cover ? <ContributionImage thumbnail key={cover} uri={cover} /> :
                      <Image source={require("../../assets/brand/muffin-pasta.png")} style={{ width: 60, height: 60 }} />}
                  </View>
                  <View style={styles.orderIdentity}>
                    <Text style={styles.compactOrderName} numberOfLines={1}>{title}</Text>
                    <Text style={styles.compactSummary} numberOfLines={1}>{orderSummary(item, t("items"))}</Text>
                    {photos > 0 && <Text style={styles.compactSummary}>{photos} {t("photosSaved")}</Text>}
                  </View>
                  <Text style={styles.compactChevron}>›</Text>
                </View> : <>
                <View style={styles.orderCardTop}>
                  <View style={styles.orderIdentity}>
                    <Text style={styles.orderName} numberOfLines={1}>
                      {orderTitle(item, t("menuFallback"))}
                    </Text>
                    <Text style={styles.orderDate}>{formatOrderDate(item.createdAt)}</Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </View>
                <View style={styles.orderMetaRow}>
                  <Text style={styles.orderMeta}>{itemCount(item)} {t("items")}</Text>
                  <Text style={styles.orderMeta}>
                    {photos > 0 ? `${photos} ${t("photosSaved")}` : t("photosToAdd")}
                  </Text>
                </View>
                </>}
              </SwipeableOrderRow>
              </View>
            );
          }}
        />
      )}
      {!showLegacyDetail && editMode && (
        <View
          pointerEvents="box-none"
          style={[styles.bulkDeletePositioner, { bottom: Math.max(insets.bottom, space(3)) }]}
        >
          <Pressable
            accessibilityRole="button"
            disabled={selectedOrderIds.size === 0 || deleting}
            style={({ pressed }) => [
              styles.bulkDeleteButton,
              selectedOrderIds.size === 0 && styles.bulkDeleteButtonDisabled,
              pressed && selectedOrderIds.size > 0 && styles.bulkDeleteButtonPressed,
            ]}
            onPress={() => void removeOrders([...selectedOrderIds])}
          >
            {deleting ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <Text style={styles.bulkDeleteText}>
                {t("deleteSelected")} ({selectedOrderIds.size})
              </Text>
            )}
          </Pressable>
        </View>
      )}
    </View>
    );
  };

  if (!compactHistory) return renderHistory(selected, insets, bottomNavOverlay);
  // Keep a full-width native stack, like Scan → Results. UIKit can then
  // place the standard back item in the Duo rail; only screen bodies inset.
  return (
    <ScreenStack style={styles.container}>
      <ScreenStackItem screenId="order-history" activityState={2}
        headerConfig={{
          title: "",
          translucent: true,
          backgroundColor: "transparent",
          hideShadow: true,
        }}>
        <NativeTabContent>
          <HistoryScreenBody render={(bodyInsets, overlay) => renderHistory(null, bodyInsets, overlay)} />
        </NativeTabContent>
      </ScreenStackItem>
      {selected && <ScreenStackItem
        key={selected.id}
        screenId="saved-order-detail"
        activityState={2}
        onDismissed={() => setSelectedId(current => current === selected.id ? null : current)}
        headerConfig={{
          backgroundColor: colors.background,
          color: colors.text,
          title: "",
          backButtonDisplayMode: "minimal",
          hideShadow: true,
        }}
      >
        <NativeTabContent>
          <HistoryScreenBody render={(bodyInsets) => renderOrderDetail(selected, bodyInsets, true)} />
        </NativeTabContent>
      </ScreenStackItem>}
    </ScreenStack>
  );
}

function HistoryScreenBody({ render }: { render: (insets: EdgeInsets, bottomNavOverlay: boolean) => React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { bottomNavOverlay } = useAdaptiveLayout();
  return <>{render(insets, bottomNavOverlay)}</>;
}

function OrderDetail({
  order,
  insetsTop,
  insetsBottom,
  nativeTitle,
  restaurantDraft,
  setRestaurantDraft,
  saveRestaurantName,
  savingLineId,
  pickPhoto,
  removePhoto,
  remotePhotos,
  sendPhoto,
  withdrawPhoto,
  signedIn,
}: {
  order: SavedOrder;
  insetsTop: number;
  insetsBottom: number;
  nativeTitle?: string;
  restaurantDraft: string;
  setRestaurantDraft: (value: string) => void;
  saveRestaurantName: () => Promise<void>;
  savingLineId: string | null;
  pickPhoto: (line: SavedOrderLine, fromCamera: boolean) => Promise<void>;
  removePhoto: (line: SavedOrderLine) => Promise<void>;
  remotePhotos: SubmittedPhoto[];
  sendPhoto: (line: SavedOrderLine) => Promise<void>;
  withdrawPhoto: (photo: SubmittedPhoto) => void;
  signedIn: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const t = useT();
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        styles.detailContent,
        {
          paddingTop: insetsTop + (nativeTitle ? space(3) : HEADER_HEIGHT + space(5)),
          paddingBottom: insetsBottom + space(10),
        },
      ]}
    >
      {nativeTitle && <View style={styles.nativeDetailTitle}>
        <Text style={styles.eyebrow}>TAVUE · FOOD MEMORY</Text>
        <Text style={[styles.title, styles.compactTitle]} accessibilityRole="header">{nativeTitle}</Text>
      </View>}
      <Image accessible={false} source={require("../../assets/brand/muffin-pasta.png")} style={{ width: 112, height: 112, alignSelf: "center" }} />
      <View style={styles.detailMeta}>
        <Text style={styles.detailDate}>{formatOrderDate(order.createdAt)}</Text>
        <Text style={styles.detailCount}>{itemCount(order)} {t("items")}</Text>
      </View>

      <View style={styles.restaurantCard}>
        <Text style={styles.fieldLabel}>{t("restaurantNameLabel")}</Text>
        <Text style={styles.fieldHelp}>{t("restaurantNameHelp")}</Text>
        <View style={styles.restaurantRow}>
          <TextInput
            value={restaurantDraft}
            onChangeText={setRestaurantDraft}
            onSubmitEditing={() => void saveRestaurantName()}
            placeholder={t("restaurantNamePlaceholder")}
            placeholderTextColor={colors.mutedSoft}
            maxLength={120}
            style={styles.restaurantInput}
            returnKeyType="done"
          />
          <Pressable style={styles.restaurantSave} onPress={() => void saveRestaurantName()}>
            <Text style={styles.restaurantSaveText}>{t("saveWord")}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.privacyNote}>
        <Text style={styles.privacyGlyph}>✓</Text>
        <Text style={styles.privacyText}>{t(photoRewardsEnabled ? "photoPrivateReview" : "contributionPrivacy")}</Text>
      </View>

      <View style={styles.detailHeadingRow}>
        <View>
          <Text style={styles.detailEyebrow}>{t("orderedDishes")}</Text>
          <Text style={styles.detailHeading}>{t("addRealPhotos")}</Text>
        </View>
      </View>

      {order.lines.map((line) => {
        const contribution = line.contribution;
        const busy = savingLineId === line.id;
        const submitted = remotePhotos.find(p => p.lineRef === line.id);
        return (
          <View key={line.id} style={styles.dishCard}>
            <View style={styles.dishHeader}>
              <View style={styles.qtyBadge}>
                <Text style={styles.qtyText}>{line.qty}×</Text>
              </View>
              <View style={styles.dishCopy}>
                <Text style={styles.dishOriginal} numberOfLines={2}>
                  {line.dish.translated_name || line.dish.original_name}
                </Text>
                {!!line.dish.translated_name && line.dish.original_name !== line.dish.translated_name &&
                  <Text style={styles.dishTranslated} numberOfLines={2}>{line.dish.original_name}</Text>}
              </View>
            </View>

            {contribution ? (
              <View>
                <ContributionImage uri={contribution.localUri} />
                <View style={styles.photoStatusRow}>
                  <View style={styles.savedDot} />
                  <View style={styles.photoStatusCopy}>
                    <Text style={styles.photoStatusTitle}>{t("photoSavedLocally")}</Text>
                    <Text style={styles.photoStatusBody}>{t(photoRewardsEnabled ? "photoDraftOnly" : "reviewNextBeta")}</Text>
                  </View>
                </View>
                <View style={styles.photoActions}>
                  <Pressable style={styles.replaceButton} onPress={() => void pickPhoto(line, false)}>
                    <Text style={styles.replaceButtonText}>{t("replacePhoto")}</Text>
                  </Pressable>
                  <Pressable style={styles.removeButton} onPress={() => void removePhoto(line)}>
                    <Text style={styles.removeButtonText}>{t("removePhoto")}</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View>
                <View style={styles.photoPlaceholder}>
                  {busy ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (
                    <>
                      <Text style={styles.cameraGlyph}>⌁</Text>
                      <Text style={styles.photoPrompt}>{t("addDishPhoto")}</Text>
                      <Text style={styles.photoRewardHint}>{t("earnOneScan")}</Text>
                    </>
                  )}
                </View>
                <View style={styles.photoActions}>
                  <Pressable
                    style={styles.cameraButton}
                    disabled={busy}
                    onPress={() => void pickPhoto(line, true)}
                  >
                    <Text style={styles.cameraButtonText}>{t("takePhoto")}</Text>
                  </Pressable>
                  <Pressable
                    style={styles.libraryButton}
                    disabled={busy}
                    onPress={() => void pickPhoto(line, false)}
                  >
                    <Text style={styles.libraryButtonText}>{t("choosePhoto")}</Text>
                  </Pressable>
                </View>
              </View>
            )}
            {photoRewardsEnabled && submitted && <View style={styles.photoStatusRow}>
              <View style={styles.photoStatusCopy}>
                <Text style={styles.photoStatusTitle}>{t(submitted.status === "approved" ? "photoApproved" : submitted.status === "pending" ? "photoInReview" : "photoNotApproved")}</Text>
              </View>
              <Pressable style={styles.removeButton} disabled={busy} onPress={() => withdrawPhoto(submitted)}>
                <Text style={styles.removeButtonText}>{t("photoWithdraw")}</Text>
              </Pressable>
            </View>}
            {photoRewardsEnabled && contribution && (!submitted || submitted.status === "rejected") &&
              <Pressable accessibilityRole="button" testID="tavue.photo.submit" style={styles.cameraButton} disabled={busy} onPress={() => void sendPhoto(line)}>
                <Text style={styles.cameraButtonText}>{busy ? t("photoUploading") : t(signedIn ? "photoSubmit" : "photoSignIn")}</Text>
              </Pressable>}
          </View>
        );
      })}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: "transparent" },
  headerMaterial: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 19 },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space(4),
    paddingBottom: space(2),
  },
  backGlass: { width: 38, height: 38, borderRadius: 19 },
  backButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  backArrow: { fontFamily: fonts.body, fontSize: 29, lineHeight: 30, color: colors.text, marginTop: -2 },
  headerCopy: { flex: 1, paddingHorizontal: space(3) },
  nativeDetailTitle: { marginBottom: space(3) },
  headerCopyRoot: { paddingHorizontal: space(1) },
  eyebrow: { fontFamily: fonts.mono, fontSize: 8, letterSpacing: 1.2, color: colors.accent },
  title: { fontFamily: fonts.display, fontSize: 27, lineHeight: 34, color: colors.text },
  editButton: {
    minWidth: 52,
    height: 34,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space(3),
    backgroundColor: colors.controlGlass,
    borderWidth: 1,
    borderColor: colors.glassLine,
  },
  editButtonPressed: { opacity: 0.65, transform: [{ scale: 0.97 }] },
  editButtonText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 11,
    color: colors.primaryAction,
  },
  listContent: { paddingHorizontal: space(5), gap: space(3) },
  compactList: { gap: 0 },
  rootTitle: { ...rootTabTitle, color: colors.text },
  compactTitle: { fontSize: 29, lineHeight: 38 },
  historyDay: {
    color: colors.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 15, paddingTop: 21, paddingBottom: 8,
  },
  compactSwipeShadow: { backgroundColor: "transparent", borderRadius: radius.image },
  compactSwipeShell: { borderRadius: radius.image },
  compactOrderCard: {
    minHeight: 88, paddingVertical: 14, paddingHorizontal: 0, borderWidth: 0,
    borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 0, backgroundColor: colors.background,
  },
  compactRowContent: { flexDirection: "row", alignItems: "center", gap: 10 },
  historyBadge: {
    width: 56, height: 70, borderRadius: 5, overflow: "hidden", backgroundColor: colors.menuLocaleFill,
    alignItems: "center", justifyContent: "center",
  },
  historyPhoto: { width: 56, height: 70 },
  historyBadgeText: { color: colors.accentStrong, fontFamily: fonts.mono, fontSize: 11 },
  compactOrderName: { fontFamily: fonts.bodyBold, fontSize: 18, color: colors.text, paddingTop: 1 },
  compactSummary: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: 2 },
  compactChevron: { color: colors.muted, fontFamily: fonts.body, fontSize: 20 },
  rewardIntro: {
    flexDirection: "row",
    gap: space(3),
    padding: space(4),
    marginBottom: space(2),
    borderRadius: radius.card,
    backgroundColor: colors.accentWash,
    borderWidth: 1,
    borderColor: colors.rewardLine,
  },
  rewardMark: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.accentMuted, alignItems: "center", justifyContent: "center" },
  rewardMarkText: { fontFamily: fonts.bodyBold, color: colors.text, fontSize: 14 },
  rewardIntroCopy: { flex: 1 },
  rewardTitle: { fontFamily: fonts.bodyBold, color: colors.text, fontSize: 15 },
  rewardBody: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  swipeShadow: {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  swipeShell: {
    position: "relative",
    overflow: "hidden",
    borderRadius: radius.card,
    backgroundColor: colors.danger,
  },
  swipeDelete: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    width: SWIPE_ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space(2),
  },
  swipeDeleteText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.onAccent,
    textAlign: "center",
  },
  orderCard: {
    minHeight: 102,
    padding: space(4),
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: "row",
    alignItems: "center",
  },
  orderCardBody: { flex: 1, minWidth: 0 },
  selectionCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginRight: space(3),
  },
  selectionCircleSelected: {
    backgroundColor: colors.primaryAction,
    borderColor: colors.primaryAction,
  },
  selectionCheck: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.onAccent,
  },
  cardPressed: { opacity: 0.72, transform: [{ scale: 0.992 }] },
  orderCardTop: { flexDirection: "row", alignItems: "center" },
  orderIdentity: { flex: 1, minWidth: 0 },
  orderName: { fontFamily: fonts.display, fontSize: 23, lineHeight: 25, color: colors.text },
  orderDate: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 2 },
  chevron: { fontFamily: fonts.body, fontSize: 26, color: colors.accent },
  orderMetaRow: { flexDirection: "row", gap: space(2), marginTop: space(3), paddingTop: space(3), borderTopWidth: 1, borderTopColor: colors.line },
  orderMeta: { fontFamily: fonts.mono, fontSize: 9, color: colors.muted, textTransform: "uppercase" },
  loader: { marginTop: space(10) },
  empty: { alignItems: "center", paddingHorizontal: space(7), paddingTop: space(12) },
  emptyGlyph: { fontFamily: fonts.display, fontSize: 44, color: colors.accent },
  emptyTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.text, textAlign: "center" },
  emptyBody: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, color: colors.muted, textAlign: "center", marginTop: space(2) },
  bulkDeletePositioner: {
    position: "absolute",
    left: space(5),
    right: space(5),
    zIndex: 85,
  },
  bulkDeleteButton: {
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space(5),
    ...shadow.glass,
  },
  bulkDeleteButtonDisabled: {
    backgroundColor: colors.mutedSoft,
    shadowOpacity: 0,
    elevation: 0,
  },
  bulkDeleteButtonPressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  bulkDeleteText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.onAccent,
  },
  detailContent: { paddingHorizontal: space(5) },
  detailMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space(4) },
  detailDate: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  detailCount: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.accentStrong, textTransform: "uppercase" },
  restaurantCard: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: 18 },
  fieldLabel: { fontFamily: fonts.bodyBold, color: colors.text, fontSize: 14 },
  fieldHelp: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  restaurantRow: { flexDirection: "row", gap: space(2), marginTop: space(3) },
  restaurantInput: { flex: 1, minWidth: 0, height: 44, borderRadius: radius.button, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.background, color: colors.text, fontFamily: fonts.body, paddingHorizontal: space(3), fontSize: 14 },
  restaurantSave: { minWidth: 70, height: 44, borderRadius: radius.button, backgroundColor: colors.text, alignItems: "center", justifyContent: "center", paddingHorizontal: space(3) },
  restaurantSaveText: { fontFamily: fonts.bodyBold, color: colors.onAccent, fontSize: 12 },
  privacyNote: { flexDirection: "row", alignItems: "flex-start", gap: space(2), marginTop: space(3), paddingHorizontal: space(2) },
  privacyGlyph: { fontFamily: fonts.bodyBold, color: colors.sage, fontSize: 13 },
  privacyText: { flex: 1, fontFamily: fonts.body, color: colors.muted, fontSize: 10, lineHeight: 15 },
  detailHeadingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: space(7), marginBottom: space(3) },
  detailEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.accentStrong },
  detailHeading: { fontFamily: fonts.display, fontSize: 25, color: colors.text },
  dishCard: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: 18 },
  dishHeader: { flexDirection: "row", gap: space(3), alignItems: "flex-start" },
  qtyBadge: { minWidth: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentWash, alignItems: "center", justifyContent: "center" },
  qtyText: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.accentStrong },
  dishCopy: { flex: 1, minWidth: 0 },
  dishOriginal: { fontFamily: fonts.native, fontWeight: "600", fontSize: 16, lineHeight: 21, color: colors.text },
  dishTranslated: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted, marginTop: 2 },
  photoPlaceholder: { height: 154, marginTop: space(4), borderRadius: radius.image, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  cameraGlyph: { fontFamily: fonts.display, fontSize: 32, color: colors.accent },
  photoPrompt: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text },
  photoRewardHint: { fontFamily: fonts.body, fontSize: 10, color: colors.sage, marginTop: 2 },
  contributionImage: { width: "100%", height: 190, marginTop: space(4), borderRadius: radius.image, backgroundColor: colors.paperLine },
  contributionImageLoading: { alignItems: "center", justifyContent: "center" },
  photoStatusRow: { flexDirection: "row", alignItems: "center", marginTop: space(3), gap: space(2) },
  savedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.sage },
  photoStatusCopy: { flex: 1 },
  photoStatusTitle: { fontFamily: fonts.bodySemibold, color: colors.text, fontSize: 15 },
  photoStatusBody: { fontFamily: fonts.body, color: colors.muted, fontSize: 13, marginTop: 1 },
  photoActions: { flexDirection: "row", gap: space(2), marginTop: space(3) },
  cameraButton: { flex: 1, minHeight: 50, paddingHorizontal: 8, borderRadius: 14, backgroundColor: colors.primaryAction, alignItems: "center", justifyContent: "center" },
  cameraButtonText: { textAlign: "center", fontFamily: fonts.bodyBold, color: colors.onAccent, fontSize: 15 },
  libraryButton: { flex: 1, minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: colors.lineStrong, alignItems: "center", justifyContent: "center" },
  libraryButtonText: { fontFamily: fonts.bodySemibold, color: colors.text, fontSize: 15 },
  replaceButton: { flex: 1, minHeight: 38, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, alignItems: "center", justifyContent: "center" },
  replaceButtonText: { fontFamily: fonts.bodySemibold, color: colors.text, fontSize: 11 },
  removeButton: { minHeight: 38, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: space(4) },
  removeButtonText: { fontFamily: fonts.body, color: colors.danger, fontSize: 11 },
});
