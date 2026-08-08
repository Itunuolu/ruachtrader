import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/notifications_provider.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<NotificationsProvider>().loadNotifications(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final notif = context.watch<NotificationsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: notif.notifications.isEmpty
          ? const RuachEmptyState(
              message: 'No notifications',
              icon: Icons.notifications_none,
            )
          : RefreshIndicator(
              onRefresh: () =>
                  context.read<NotificationsProvider>().loadNotifications(),
              child: ListView(
                padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
                children: notif.notifications
                    .map(
                      (n) => RuachCard(
                        onTap: () {
                          if (!n.read) {
                            context.read<NotificationsProvider>().markRead(
                              n.id,
                            );
                          }
                        },
                        child: Row(
                          children: [
                            if (!n.read)
                              Container(
                                width: 8,
                                height: 8,
                                decoration: const BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: RuachColors.info,
                                ),
                              ),
                            if (!n.read) const SizedBox(width: RuachSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    n.title,
                                    style: RuachTypography.titleMedium(isDark)
                                        .copyWith(
                                          fontWeight: n.read
                                              ? FontWeight.w400
                                              : FontWeight.w600,
                                        ),
                                  ),
                                  const SizedBox(height: RuachSpacing.xxs),
                                  Text(
                                    n.body,
                                    style: RuachTypography.bodyMedium(isDark),
                                  ),
                                  const SizedBox(height: RuachSpacing.xxs),
                                  Text(
                                    _formatTime(n.createdAt),
                                    style: RuachTypography.bodySmall(isDark)
                                        .copyWith(
                                          color: isDark
                                              ? RuachColors.textSecondaryDark
                                              : RuachColors.textSecondaryLight,
                                        ),
                                  ),
                                ],
                              ),
                            ),
                            if (n.deploymentId != null)
                              Icon(
                                Icons.chevron_right,
                                color: isDark
                                    ? RuachColors.textSecondaryDark
                                    : RuachColors.textSecondaryLight,
                              ),
                          ],
                        ),
                      ),
                    )
                    .toList(),
              ),
            ),
    );
  }

  String _formatTime(DateTime dt) {
    final diff = DateTime.now().difference(dt);
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return '${dt.day}/${dt.month}/${dt.year}';
  }
}
